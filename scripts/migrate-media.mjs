/**
 * Media Migration Script for Beyond the Signal:
 *  - Images -> Cloudinary (signed upload, f_auto,q_auto,w_1600) -> updates public.images
 *  - GLBs   -> Supabase Storage 'models' bucket -> updates public.artifact_models
 *
 * Preserves local_fallback_url in every row so offline/fallback mode keeps working.
 *
 * Usage:
 *   node scripts/migrate-media.mjs --dry-run   # Verify local files, sizes, checksums, and MIME types
 *   node scripts/migrate-media.mjs             # Upload to Cloudinary & Supabase Storage + verify URLs
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const ALLOWED_IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_MODEL_BYTES = 50 * 1024 * 1024;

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

async function loadLocalMedia() {
  const server = await createServer({
    root: ROOT,
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
  });
  try {
    const { objectImages } = await server.ssrLoadModule("/src/data/objectImages.ts");
    const { artifactModels } = await server.ssrLoadModule("/src/data/artifactModels.ts");
    return { objectImages, artifactModels };
  } finally {
    await server.close();
  }
}

async function uploadImageCloudinary(absPath, imageId) {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("Missing CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, or CLOUDINARY_API_SECRET");
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = "beyond-the-signal/catalog";
  const publicId = imageId;
  const paramsToSign = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
  const signature = createHash("sha1").update(paramsToSign).digest("hex");

  const blob = new Blob([readFileSync(absPath)]);
  const form = new FormData();
  form.append("file", blob, path.basename(absPath));
  form.append("folder", folder);
  form.append("public_id", publicId);
  form.append("timestamp", String(timestamp));
  form.append("api_key", apiKey);
  form.append("signature", signature);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    throw new Error(`Cloudinary upload failed for ${imageId} (${res.status}): ${await res.text()}`);
  }
  const data = await res.json();
  return {
    cloudinary_public_id: data.public_id,
    resource_type: data.resource_type ?? "image",
    width: data.width ?? null,
    height: data.height ?? null,
    url: `https://res.cloudinary.com/${cloudName}/image/upload/f_auto,q_auto,w_1600/${data.public_id}`,
  };
}

async function uploadModelSupabase(absPath, storageKey) {
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  const buf = readFileSync(absPath);
  const res = await fetch(`${supabaseUrl}/storage/v1/object/models/${storageKey}`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "model/gltf-binary",
      "x-upsert": "true",
    },
    body: buf,
  });
  if (!res.ok) {
    throw new Error(`Supabase Storage upload failed for ${storageKey} (${res.status}): ${await res.text()}`);
  }
  return `${supabaseUrl}/storage/v1/object/public/models/${storageKey}`;
}

async function patchTableRow(table, id, patch) {
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const res = await fetch(`${supabaseUrl}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    throw new Error(`Failed to patch ${table}/${id} (${res.status}): ${await res.text()}`);
  }
}

async function main() {
  loadDotEnv();
  const dryRun = process.argv.includes("--dry-run");
  const { objectImages, artifactModels } = await loadLocalMedia();

  const images = Object.values(objectImages).flat();
  const missingImages = [];
  const invalidImages = [];
  const imageManifest = [];

  for (const img of images) {
    const abs = path.join(ROOT, "public", img.url.replace(/^\//, ""));
    if (!existsSync(abs)) {
      missingImages.push(img.url);
      continue;
    }
    const ext = path.extname(abs).toLowerCase();
    const size = statSync(abs).size;
    if (!ALLOWED_IMAGE_EXT.has(ext) || size > MAX_IMAGE_BYTES) {
      invalidImages.push({ id: img.id, ext, size });
      continue;
    }
    imageManifest.push({ id: img.id, abs, size });
  }

  const missingModels = [];
  const invalidModels = [];
  const modelManifest = [];

  for (const model of artifactModels) {
    const abs = path.join(ROOT, "public", model.file.replace(/^\//, ""));
    if (!existsSync(abs)) {
      missingModels.push(model.file);
      continue;
    }
    const buf = readFileSync(abs);
    const size = buf.length;
    if (size > MAX_MODEL_BYTES) {
      invalidModels.push({ id: model.id, size });
      continue;
    }
    const checksum = createHash("sha256").update(buf).digest("hex");
    const storageKey = `artifacts/${path.basename(model.file)}`;
    modelManifest.push({ id: model.id, abs, size, checksum, storageKey });
  }

  if (dryRun) {
    console.log("DRY RUN — Media Migration Verification:");
    console.log(
      JSON.stringify(
        {
          imagesFound: imageManifest.length,
          missingImages,
          invalidImages,
          modelsFound: modelManifest.length,
          missingModels,
          invalidModels,
          totalModelMB: Number((modelManifest.reduce((s, m) => s + m.size, 0) / 1024 / 1024).toFixed(2)),
        },
        null,
        2,
      ),
    );
    if (missingImages.length || invalidImages.length || missingModels.length || invalidModels.length) {
      process.exit(1);
    }
    return;
  }

  const brokenUrls = [];
  let uploadedImages = 0;
  for (const item of imageManifest) {
    const uploaded = await uploadImageCloudinary(item.abs, item.id);
    await patchTableRow("images", item.id, uploaded);
    const check = await fetch(uploaded.url, { method: "HEAD" });
    if (!check.ok) brokenUrls.push(uploaded.url);
    uploadedImages += 1;
  }

  let uploadedModels = 0;
  for (const item of modelManifest) {
    const publicUrl = await uploadModelSupabase(item.abs, item.storageKey);
    await patchTableRow("artifact_models", item.id, {
      model_bucket: "models",
      model_key: item.storageKey,
      size_bytes: item.size,
      checksum_sha256: item.checksum,
    });
    const check = await fetch(publicUrl, { method: "HEAD" });
    if (!check.ok) brokenUrls.push(publicUrl);
    uploadedModels += 1;
  }

  console.log(
    JSON.stringify(
      {
        uploadedImages,
        uploadedModels,
        missingImages,
        missingModels,
        brokenUrls,
      },
      null,
      2,
    ),
  );
  if (brokenUrls.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
