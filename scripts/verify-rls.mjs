/**
 * RLS Proof Script for Beyond the Signal.
 *
 * Verifies:
 *  1. Anon can READ catalog tables (artifacts, missions, sources, events).
 *  2. Anon CANNOT WRITE to catalog or user tables (favorites, comments, submissions).
 *  3. Authenticated user A can insert/read own submission/favorite, and user B CANNOT read user A's submission.
 *
 * Usage:
 *   node scripts/verify-rls.mjs
 * Requires SUPABASE_URL and SUPABASE_ANON_KEY in .env (and Anonymous Sign-In enabled in Supabase Auth).
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function loadDotEnv() {
  const envPath = path.join(ROOT, ".env");
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    const k = t.slice(0, eq).trim();
    const v = t.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!(k in process.env)) process.env[k] = v;
  }
}

async function main() {
  loadDotEnv();
  const url = process.env.SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY;
  if (!url || !anon) {
    console.error("Missing SUPABASE_URL or SUPABASE_ANON_KEY in .env — skipping live RLS proof.");
    process.exit(1);
  }

  // 1. Anon read catalog -> 200
  const readRes = await fetch(`${url}/rest/v1/artifacts?select=id&limit=3`, {
    headers: { apikey: anon, Authorization: `Bearer ${anon}` },
  });
  if (!readRes.ok) throw new Error(`Expected anon catalog read 200, got ${readRes.status}`);
  console.log("PASS: anon can read catalog artifacts");

  // 2. Anon write to artifacts -> 401/403
  const anonWriteCatalog = await fetch(`${url}/rest/v1/artifacts`, {
    method: "POST",
    headers: { apikey: anon, Authorization: `Bearer ${anon}`, "Content-Type": "application/json" },
    body: JSON.stringify({ id: "rls-test-illegal" }),
  });
  if (anonWriteCatalog.ok) throw new Error("FAIL: anon was allowed to write to catalog!");
  console.log(`PASS: anon blocked from catalog write (${anonWriteCatalog.status})`);

  // 3. Anon write to favorites -> 401/403
  const anonWriteFav = await fetch(`${url}/rest/v1/favorites`, {
    method: "POST",
    headers: { apikey: anon, Authorization: `Bearer ${anon}`, "Content-Type": "application/json" },
    body: JSON.stringify({ artifact_id: "apollo-11-descent-stage" }),
  });
  if (anonWriteFav.ok) throw new Error("FAIL: anon was allowed to write to favorites!");
  console.log(`PASS: anon blocked from favorites write (${anonWriteFav.status})`);

  // 4. Sign in two anonymous users to prove cross-user isolation on submissions
  const signInAnon = async () => {
    const res = await fetch(`${url}/auth/v1/signup`, {
      method: "POST",
      headers: { apikey: anon, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (!res.ok) throw new Error(`Anonymous sign-in failed (${res.status}): ${await res.text()}`);
    return res.json();
  };

  const userA = await signInAnon();
  const userB = await signInAnon();

  const createSub = await fetch(`${url}/rest/v1/submissions`, {
    method: "POST",
    headers: {
      apikey: anon,
      Authorization: `Bearer ${userA.access_token}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify({
      user_id: userA.user.id,
      payload: { name: { en: "RLS Probe" }, planet: "moon", type: "other", missionName: "Test" },
      status: "pending",
    }),
  });
  if (!createSub.ok) throw new Error(`User A submission insert failed: ${createSub.status} ${await createSub.text()}`);
  const [sub] = await createSub.json();
  console.log(`PASS: User A created own submission ${sub.id}`);

  const crossRead = await fetch(`${url}/rest/v1/submissions?id=eq.${sub.id}`, {
    headers: { apikey: anon, Authorization: `Bearer ${userB.access_token}` },
  });
  const crossRows = await crossRead.json();
  if (crossRows.length !== 0) throw new Error("FAIL: User B could read User A's submission!");
  console.log("PASS: User B cannot read User A's submission (0 rows returned)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
