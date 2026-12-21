/**
 * Seed script for Beyond the Signal (Supabase Postgres).
 *
 * Loads local TypeScript catalog data via Vite SSR loader so src/data remains
 * the single source of truth, then upserts all tables in dependency order and
 * verifies row counts + ID parity against local data.
 *
 * Usage:
 *   node scripts/seed-supabase.mjs --dry-run   # Validate data & print parity counts
 *   node scripts/seed-supabase.mjs             # Upsert into Supabase (requires .env)
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function loadDotEnv() {
  const envPath = path.join(ROOT, ".env");
  if (!existsSync(envPath)) return;
  const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!(key in process.env)) process.env[key] = value;
  }
}

function sha256File(absPath) {
  const buf = readFileSync(absPath);
  return {
    sizeBytes: statSync(absPath).size,
    checksumSha256: createHash("sha256").update(buf).digest("hex"),
  };
}

async function loadLocalCatalog() {
  const server = await createServer({
    root: ROOT,
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
  });
  try {
    const { catalog, catalogIssues, timeline } = await server.ssrLoadModule("/src/data/catalog.ts");
    const { artifactModels, relicGroups } = await server.ssrLoadModule("/src/data/artifactModels.ts");
    const { objectImages } = await server.ssrLoadModule("/src/data/objectImages.ts");
    if (catalogIssues.length > 0) {
      throw new Error(`Catalog validation failed: ${catalogIssues.join("; ")}`);
    }
    return { catalog, timeline, artifactModels, relicGroups, objectImages };
  } finally {
    await server.close();
  }
}

async function supabaseRest(baseUrl, serviceKey, table, method, body, query = "") {
  const res = await fetch(`${baseUrl}/rest/v1/${table}${query}`, {
    method,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
      Prefer: method === "POST" ? "resolution=merge-duplicates,return=minimal" : "return=representation",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Supabase ${method} ${table} failed (${res.status}): ${text}`);
  }
  return method === "GET" ? res.json() : null;
}

async function main() {
  loadDotEnv();
  const dryRun = process.argv.includes("--dry-run");
  const { catalog, timeline, artifactModels, relicGroups, objectImages } = await loadLocalCatalog();

  const sourceRows = catalog.sources.map((s) => ({
    id: s.id,
    title: s.title,
    publisher: s.publisher,
    url: s.url,
    type: s.type,
    accessed_date: s.accessedDate,
    notes: s.notes ?? null,
  }));

  const missionRows = catalog.missions.map((m) => ({
    id: m.id,
    name_en: m.name.en,
    name_bn: m.name.bn,
    agency: m.agency,
    country: m.country,
    planet: m.planet,
    mission_type: m.missionType,
    launch_date: m.launchDate ?? null,
    arrival_date: m.arrivalDate ?? null,
    end_date: m.endDate ?? null,
    status: m.status,
    description_en: m.description.en,
    description_bn: m.description.bn,
    objectives_en: m.objectives.en,
    objectives_bn: m.objectives.bn,
  }));

  const missionSourceRows = catalog.missions.flatMap((m) =>
    m.sources.map((sourceId) => ({ mission_id: m.id, source_id: sourceId })),
  );

  const artifactRows = catalog.objects.map((o) => ({
    id: o.id,
    name_en: o.name.en,
    name_bn: o.name.bn,
    planet: o.planet,
    type: o.type,
    status: o.status,
    mission_id: o.missionId,
    precision: o.location.precision,
    lat: o.location.latitude,
    lon: o.location.longitude,
    coordinate_system: o.location.coordinateSystem,
    location_name: o.location.locationName,
    region: o.location.region ?? null,
    location_source_id: o.location.sourceId,
    summary_en: o.summary.en,
    summary_bn: o.summary.bn,
    story_en: o.story.en,
    story_bn: o.story.bn,
    significance_en: o.significance.en,
    significance_bn: o.significance.bn,
    provisional: false,
  }));

  const artifactSourceRows = catalog.objects.flatMap((o) =>
    o.sources.map((sourceId) => ({ artifact_id: o.id, source_id: sourceId })),
  );

  const imageRows = [];
  const artifactImageRows = [];
  for (const [artifactId, imgs] of Object.entries(objectImages)) {
    imgs.forEach((img, idx) => {
      imageRows.push({
        id: img.id,
        cloudinary_public_id: null,
        resource_type: "image",
        url: img.url,
        local_fallback_url: img.url,
        width: null,
        height: null,
        credit: img.credit,
        alt_en: img.alt.en,
        alt_bn: img.alt.bn,
        source_id: img.sourceId,
        image_type: img.type,
      });
      artifactImageRows.push({
        artifact_id: artifactId,
        image_id: img.id,
        sort_order: idx,
      });
    });
  }

  const relicGroupRows = relicGroups.map((g, idx) => ({
    id: g.id,
    title_en: g.title.en,
    title_bn: g.title.bn,
    tagline_en: g.tagline.en,
    tagline_bn: g.tagline.bn,
    blurb_en: g.blurb.en,
    blurb_bn: g.blurb.bn,
    provisional: Boolean(g.provisional),
    sort_order: idx,
  }));

  const artifactModelRows = artifactModels.map((m) => {
    const rel = m.file.replace(/^\//, "");
    const abs = path.join(ROOT, "public", rel);
    const fileMeta = existsSync(abs) ? sha256File(abs) : { sizeBytes: null, checksumSha256: null };
    return {
      id: m.id,
      group_id: m.group,
      name_en: m.name.en,
      name_bn: m.name.bn,
      mission_en: m.mission.en,
      mission_bn: m.mission.bn,
      kind_en: m.kind.en,
      kind_bn: m.kind.bn,
      description_en: m.description.en,
      description_bn: m.description.bn,
      significance_en: m.significance.en,
      significance_bn: m.significance.bn,
      source_label_en: m.sourceLabel.en,
      source_label_bn: m.sourceLabel.bn,
      source_url: m.sourceUrl,
      model_bucket: "models",
      model_key: `artifacts/${path.basename(m.file)}`,
      local_fallback_url: m.file,
      size_bytes: fileMeta.sizeBytes,
      checksum_sha256: fileMeta.checksumSha256,
      mime_type: "model/gltf-binary",
      object_ids: m.objectIds,
      provisional: Boolean(m.provisional),
    };
  });

  const eventRows = timeline.map((e) => ({
    id: e.id,
    object_id: e.objectId,
    mission_id: e.missionId,
    date: e.date,
    kind: e.kind,
    label_en: e.label.en,
    label_bn: e.label.bn,
    description_en: e.description.en,
    description_bn: e.description.bn,
  }));

  const expectedCounts = {
    sources: sourceRows.length,
    missions: missionRows.length,
    mission_sources: missionSourceRows.length,
    artifacts: artifactRows.length,
    artifact_sources: artifactSourceRows.length,
    images: imageRows.length,
    artifact_images: artifactImageRows.length,
    relic_groups: relicGroupRows.length,
    artifact_models: artifactModelRows.length,
    events: eventRows.length,
  };

  if (dryRun) {
    const missingModels = artifactModelRows.filter((m) => m.size_bytes === null).map((m) => m.local_fallback_url);
    console.log("DRY RUN — Local catalog parity summary:");
    console.log(JSON.stringify({ expectedCounts, missingModels }, null, 2));
    if (missingModels.length > 0) {
      throw new Error(`Missing local GLB files: ${missingModels.join(", ")}`);
    }
    return;
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment/.env");
  }

  // Upsert in foreign-key dependency order
  await supabaseRest(supabaseUrl, serviceKey, "sources", "POST", sourceRows);
  await supabaseRest(supabaseUrl, serviceKey, "missions", "POST", missionRows);
  await supabaseRest(supabaseUrl, serviceKey, "mission_sources", "POST", missionSourceRows);
  await supabaseRest(supabaseUrl, serviceKey, "artifacts", "POST", artifactRows);
  await supabaseRest(supabaseUrl, serviceKey, "artifact_sources", "POST", artifactSourceRows);
  await supabaseRest(supabaseUrl, serviceKey, "images", "POST", imageRows);
  await supabaseRest(supabaseUrl, serviceKey, "artifact_images", "POST", artifactImageRows);
  await supabaseRest(supabaseUrl, serviceKey, "relic_groups", "POST", relicGroupRows);
  await supabaseRest(supabaseUrl, serviceKey, "artifact_models", "POST", artifactModelRows);
  await supabaseRest(supabaseUrl, serviceKey, "events", "POST", eventRows);

  // Verify parity: counts and IDs match local data
  const checks = [
    ["sources", sourceRows.map((r) => r.id)],
    ["missions", missionRows.map((r) => r.id)],
    ["artifacts", artifactRows.map((r) => r.id)],
    ["images", imageRows.map((r) => r.id)],
    ["relic_groups", relicGroupRows.map((r) => r.id)],
    ["artifact_models", artifactModelRows.map((r) => r.id)],
    ["events", eventRows.map((r) => r.id)],
  ];

  const report = {};
  for (const [table, expectedIds] of checks) {
    const remote = await supabaseRest(supabaseUrl, serviceKey, table, "GET", null, "?select=id");
    const remoteIds = new Set(remote.map((r) => r.id));
    const missing = expectedIds.filter((id) => !remoteIds.has(id));
    report[table] = { expected: expectedIds.length, actual: remote.length, missing };
    if (missing.length > 0) {
      throw new Error(`Parity mismatch on ${table}: missing ${missing.join(", ")}`);
    }
  }

  console.log("Seed complete & parity verified:");
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
