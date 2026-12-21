// =============================================================================
// Supabase Edge Function: /api Gateway
// Single-platform router for Beyond the Signal (Deno Web Standard API)
// =============================================================================
import { z } from "npm:zod@4.6.5";

const ALLOWED_IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const ALLOWED_MODEL_MIME = new Set(["model/gltf-binary", "application/octet-stream"]);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_MODEL_BYTES = 50 * 1024 * 1024; // 50 MB

const writeBuckets = new Map<string, { count: number; resetAt: number }>();

function getEnv(name: string, fallback = ""): string {
  return (globalThis as { Deno?: { env: { get: (k: string) => string | undefined } } }).Deno?.env.get(name) ?? fallback;
}

function corsHeaders(origin: string | null): Record<string, string> {
  const allowlist = getEnv("CORS_ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedOrigin = origin && allowlist.includes(origin) ? origin : allowlist[0] ?? "*";
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
    Vary: "Origin",
  };
}

function jsonResponse(
  data: unknown,
  status: number,
  origin: string | null,
  cacheControl: string,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
      ...corsHeaders(origin),
      ...extraHeaders,
    },
  });
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  requestId: string,
  origin: string | null,
  details?: unknown,
  extraHeaders: Record<string, string> = {},
): Response {
  return jsonResponse(
    { error: { code, message, ...(details !== undefined ? { details } : {}) }, requestId },
    status,
    origin,
    "no-store",
    extraHeaders,
  );
}

function checkWriteRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  const limit = Number(getEnv("RATE_LIMIT_WRITE_PER_MIN", "20")) || 20;
  const now = Date.now();
  const entry = writeBuckets.get(key);
  if (!entry || now >= entry.resetAt) {
    writeBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= limit) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

async function sha1Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest("SHA-1", data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function uploadToCloudinary(file: File): Promise<{
  public_id: string;
  resource_type: string;
  secure_url: string;
  width: number | null;
  height: number | null;
}> {
  const cloudName = getEnv("CLOUDINARY_CLOUD_NAME");
  const apiKey = getEnv("CLOUDINARY_API_KEY");
  const apiSecret = getEnv("CLOUDINARY_API_SECRET");
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("Cloudinary server credentials are not configured");
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = "beyond-the-signal/submissions";
  const toSign = `folder=${folder}&timestamp=${timestamp}${apiSecret}`;
  const signature = await sha1Hex(toSign);

  const form = new FormData();
  form.append("file", file);
  form.append("folder", folder);
  form.append("timestamp", String(timestamp));
  form.append("api_key", apiKey);
  form.append("signature", signature);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Cloudinary upload failed (${res.status}): ${errText}`);
  }
  const json = await res.json();
  const optimizedUrl = `https://res.cloudinary.com/${cloudName}/image/upload/f_auto,q_auto,w_1600/${json.public_id}`;
  return {
    public_id: json.public_id,
    resource_type: json.resource_type ?? "image",
    secure_url: optimizedUrl,
    width: typeof json.width === "number" ? json.width : null,
    height: typeof json.height === "number" ? json.height : null,
  };
}

// -----------------------------------------------------------------------------
// Zod Request Schemas
// -----------------------------------------------------------------------------

const artifactsQuerySchema = z.object({
  planet: z.enum(["moon", "mars"]).optional(),
  type: z
    .enum([
      "lander",
      "rover",
      "instrument",
      "descent_stage",
      "spacecraft_component",
      "impact_hardware",
      "experiment",
      "other",
    ])
    .optional(),
  status: z
    .enum(["active", "inactive", "mission_complete", "communication_lost", "destroyed", "impacted", "unknown"])
    .optional(),
  precision: z.enum(["exact", "approximate", "estimated", "unknown"]).optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(120),
  planet: z.enum(["moon", "mars"]).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const favoriteBodySchema = z.object({
  artifact_id: z.string().trim().min(1).max(120),
});

const commentBodySchema = z.object({
  artifact_id: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(2000),
});

const submissionPayloadSchema = z.object({
  name: z.object({ en: z.string().trim().min(1).max(200), bn: z.string().trim().max(200).optional() }),
  planet: z.enum(["moon", "mars"]),
  type: z.enum([
    "lander",
    "rover",
    "instrument",
    "descent_stage",
    "spacecraft_component",
    "impact_hardware",
    "experiment",
    "other",
  ]),
  missionName: z.string().trim().min(1).max(200),
  lat: z.number().gte(-90).lte(90).optional(),
  lon: z.number().gte(-180).lte(180).optional(),
  notes: z.string().trim().max(2000).optional(),
  mlPrediction: z
    .object({
      predictedClass: z.string(),
      confidence: z.number().min(0).max(1),
      confirmedByUser: z.boolean(),
    })
    .optional(),
});

// -----------------------------------------------------------------------------
// Supabase PostgREST / Auth Helpers
// -----------------------------------------------------------------------------

async function supaFetch(
  path: string,
  options: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {},
) {
  const supabaseUrl = getEnv("SUPABASE_URL");
  const anonKey = getEnv("SUPABASE_ANON_KEY");
  const authToken = options.token ?? anonKey;
  const res = await fetch(`${supabaseUrl}${path}`, {
    method: options.method ?? "GET",
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${authToken}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  return res;
}

async function requireUser(req: Request): Promise<{ id: string; token: string } | null> {
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;
  const res = await supaFetch("/auth/v1/user", { token });
  if (!res.ok) return null;
  const user = await res.json();
  return user?.id ? { id: user.id as string, token } : null;
}

function normalizePath(pathname: string): string {
  // Supabase Edge Function strips /functions/v1 internally (so /functions/v1/api/api/artifacts arrives as /api/api/artifacts).
  const stripped = pathname.replace(/^\/functions\/v1/, "").replace(/^(\/api)+/, "");
  return stripped || "/";
}

const CATALOG_CACHE = "public, max-age=60, stale-while-revalidate=300";
const NASA_CACHE = "public, max-age=3600, stale-while-revalidate=86400";

async function fetchWithRetry(targetUrl: string, timeoutMs = 5000): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(targetUrl, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok || res.status < 500) return res;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
    }
  }
  throw lastErr ?? new Error("Upstream NASA request failed");
}

export async function handleRequest(req: Request): Promise<Response> {
  const requestId = crypto.randomUUID();
  const origin = req.headers.get("origin");
  const url = new URL(req.url);
  const route = normalizePath(url.pathname);
  const startedAt = Date.now();

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }

  try {
    // 1. GET /health
    if (req.method === "GET" && (route === "/health" || route === "/")) {
      return jsonResponse(
        { ok: true, service: "beyond-the-signal-api", timestamp: new Date().toISOString(), requestId },
        200,
        origin,
        "no-store",
      );
    }

    // 2. GET /api/artifacts
    if (req.method === "GET" && route === "/artifacts") {
      const parsed = artifactsQuerySchema.safeParse(Object.fromEntries(url.searchParams));
      if (!parsed.success) {
        return errorResponse(400, "VALIDATION_ERROR", "Invalid query parameters", requestId, origin, parsed.error.issues);
      }
      const { planet, type, status, precision, q, page, limit } = parsed.data;
      const offset = (page - 1) * limit;
      const filters: string[] = [
        "select=*,missions(id,name_en,name_bn,agency,country,arrival_date),artifact_images(sort_order,images(*)),artifact_sources(source_id)",
        `limit=${limit}`,
        `offset=${offset}`,
        "order=id.asc",
      ];
      if (planet) filters.push(`planet=eq.${planet}`);
      if (type) filters.push(`type=eq.${type}`);
      if (status) filters.push(`status=eq.${status}`);
      if (precision) filters.push(`precision=eq.${precision}`);
      if (q) {
        const safe = encodeURIComponent(`*${q}*`);
        filters.push(`or=(name_en.ilike.${safe},name_bn.ilike.${safe},location_name.ilike.${safe},summary_en.ilike.${safe})`);
      }
      const res = await supaFetch(`/rest/v1/artifacts?${filters.join("&")}`, {
        headers: { Prefer: "count=exact" },
      });
      if (!res.ok) {
        return errorResponse(502, "UPSTREAM_ERROR", "Failed to query artifacts", requestId, origin);
      }
      const rows = await res.json();
      const contentRange = res.headers.get("content-range") ?? "";
      const total = Number(contentRange.split("/")[1]) || rows.length;
      return jsonResponse({ data: rows, pagination: { page, limit, total } }, 200, origin, CATALOG_CACHE);
    }

    // 3. GET /api/artifacts/:id
    if (req.method === "GET" && route.startsWith("/artifacts/")) {
      const id = decodeURIComponent(route.slice("/artifacts/".length));
      if (!id || id.includes("/")) {
        return errorResponse(400, "INVALID_ID", "Invalid artifact id", requestId, origin);
      }
      const res = await supaFetch(
        `/rest/v1/artifacts?id=eq.${encodeURIComponent(id)}&select=*,missions(*),artifact_images(sort_order,images(*)),artifact_sources(sources(*))`,
      );
      if (!res.ok) {
        return errorResponse(502, "UPSTREAM_ERROR", "Failed to load artifact", requestId, origin);
      }
      const rows = await res.json();
      if (!rows.length) {
        return errorResponse(404, "NOT_FOUND", `Artifact '${id}' not found`, requestId, origin);
      }
      return jsonResponse({ data: rows[0] }, 200, origin, CATALOG_CACHE);
    }

    // 4. GET /api/timeline
    if (req.method === "GET" && route === "/timeline") {
      const planet = url.searchParams.get("planet");
      const query = planet && (planet === "moon" || planet === "mars")
        ? `select=*,artifacts!inner(planet)&artifacts.planet=eq.${planet}&order=date.asc`
        : "select=*&order=date.asc";
      const res = await supaFetch(`/rest/v1/events?${query}`);
      if (!res.ok) {
        return errorResponse(502, "UPSTREAM_ERROR", "Failed to query timeline", requestId, origin);
      }
      const rows = await res.json();
      return jsonResponse({ data: rows }, 200, origin, CATALOG_CACHE);
    }

    // 5. GET /api/search
    if (req.method === "GET" && route === "/search") {
      const parsed = searchQuerySchema.safeParse(Object.fromEntries(url.searchParams));
      if (!parsed.success) {
        return errorResponse(400, "VALIDATION_ERROR", "Invalid search query", requestId, origin, parsed.error.issues);
      }
      const { q, planet, limit } = parsed.data;
      const safe = encodeURIComponent(`*${q}*`);
      const parts = [
        `select=id,name_en,name_bn,planet,type,status,location_name,summary_en`,
        `or=(name_en.ilike.${safe},name_bn.ilike.${safe},location_name.ilike.${safe},summary_en.ilike.${safe})`,
        `limit=${limit}`,
      ];
      if (planet) parts.push(`planet=eq.${planet}`);
      const res = await supaFetch(`/rest/v1/artifacts?${parts.join("&")}`);
      if (!res.ok) {
        return errorResponse(502, "UPSTREAM_ERROR", "Search failed", requestId, origin);
      }
      const rows = await res.json();
      return jsonResponse({ data: rows, query: q }, 200, origin, CATALOG_CACHE);
    }

    // 5b. GET /api/nasa/images (NASA Image and Video Library — no key required)
    if (req.method === "GET" && route === "/nasa/images") {
      const q = (url.searchParams.get("q") ?? "apollo lunar module").trim().slice(0, 100);
      const limit = Math.min(12, Math.max(1, Number(url.searchParams.get("limit") ?? "4") || 4));
      const target = `https://images-api.nasa.gov/search?q=${encodeURIComponent(q)}&media_type=image&page_size=${limit}`;
      const res = await fetchWithRetry(target, 6000);
      if (!res.ok) {
        return errorResponse(502, "NASA_UPSTREAM_ERROR", `NASA Images returned ${res.status}`, requestId, origin);
      }
      const json = await res.json();
      const items = (json?.collection?.items ?? []).slice(0, limit).map((item: {
        data?: Array<{ nasa_id?: string; title?: string; description?: string; date_created?: string; center?: string }>;
        links?: Array<{ href?: string }>;
      }) => {
        const meta = item.data?.[0] ?? {};
        const nasaId = meta.nasa_id ?? "";
        return {
          nasaId,
          title: meta.title ?? "",
          description: (meta.description ?? "").slice(0, 260),
          dateCreated: meta.date_created ?? null,
          center: meta.center ?? "NASA",
          imageUrl: item.links?.[0]?.href ?? null,
          recordUrl: nasaId ? `https://images.nasa.gov/details/${encodeURIComponent(nasaId)}` : "https://images.nasa.gov/",
        };
      });
      return jsonResponse({ data: items, query: q, source: "NASA Image and Video Library" }, 200, origin, NASA_CACHE);
    }

    // 5c. GET /api/nasa/apod (Astronomy Picture of the Day — server-side key or DEMO_KEY)
    if (req.method === "GET" && route === "/nasa/apod") {
      const apiKey = getEnv("NASA_API_KEY", "DEMO_KEY") || "DEMO_KEY";
      const res = await fetchWithRetry(`https://api.nasa.gov/planetary/apod?api_key=${encodeURIComponent(apiKey)}`, 6000);
      if (!res.ok) {
        return errorResponse(res.status === 429 ? 429 : 502, "NASA_UPSTREAM_ERROR", `NASA APOD returned ${res.status}`, requestId, origin);
      }
      const json = await res.json();
      return jsonResponse(
        {
          data: {
            title: json.title,
            date: json.date,
            explanation: json.explanation,
            mediaType: json.media_type,
            url: json.url,
            hdurl: json.hdurl ?? null,
            copyright: json.copyright ?? "NASA / Public Domain",
            recordUrl: "https://apod.nasa.gov/apod/astropix.html",
          },
          usingDemoKey: apiKey === "DEMO_KEY",
        },
        200,
        origin,
        NASA_CACHE,
      );
    }

    // 5d. GET /api/nasa/mars-photos (Mars Rover Photos — server-side key or DEMO_KEY)
    if (req.method === "GET" && route === "/nasa/mars-photos") {
      const rover = (url.searchParams.get("rover") ?? "curiosity").toLowerCase();
      if (!["curiosity", "perseverance", "opportunity", "spirit"].includes(rover)) {
        return errorResponse(400, "VALIDATION_ERROR", "Unsupported Mars rover", requestId, origin);
      }
      const sol = Math.max(0, Number(url.searchParams.get("sol") ?? "1000") || 1000);
      const apiKey = getEnv("NASA_API_KEY", "DEMO_KEY") || "DEMO_KEY";
      const res = await fetchWithRetry(
        `https://api.nasa.gov/mars-photos/api/v1/rovers/${rover}/photos?sol=${sol}&page=1&api_key=${encodeURIComponent(apiKey)}`,
        6000,
      );
      if (!res.ok) {
        return errorResponse(res.status === 429 ? 429 : 502, "NASA_UPSTREAM_ERROR", `Mars Photos returned ${res.status}`, requestId, origin);
      }
      const json = await res.json();
      const photos = (json?.photos ?? []).slice(0, 4).map((p: {
        id: number;
        img_src: string;
        earth_date: string;
        camera?: { full_name?: string };
        rover?: { name?: string };
      }) => ({
        id: p.id,
        imgSrc: p.img_src,
        earthDate: p.earth_date,
        camera: p.camera?.full_name ?? "",
        rover: p.rover?.name ?? rover,
        recordUrl: `https://mars.nasa.gov/msl/multimedia/raw-images/`,
      }));
      return jsonResponse({ data: photos, rover, sol, usingDemoKey: apiKey === "DEMO_KEY" }, 200, origin, NASA_CACHE);
    }

    // Rate-limit & auth gate for all write endpoints
    if (req.method === "POST") {
      const user = await requireUser(req);
      if (!user) {
        return errorResponse(401, "UNAUTHORIZED", "Authentication required", requestId, origin);
      }
      const ip = req.headers.get("x-forwarded-for") ?? user.id;
      const rl = checkWriteRateLimit(`${user.id}:${ip}`);
      if (!rl.allowed) {
        return errorResponse(429, "RATE_LIMITED", "Too many write requests", requestId, origin, undefined, {
          "Retry-After": String(rl.retryAfterSec),
        });
      }

      // 6. POST /api/favorites
      if (route === "/favorites") {
        const body = await req.json().catch(() => null);
        const parsed = favoriteBodySchema.safeParse(body);
        if (!parsed.success) {
          return errorResponse(400, "VALIDATION_ERROR", "Invalid favorite payload", requestId, origin, parsed.error.issues);
        }
        const res = await supaFetch("/rest/v1/favorites", {
          method: "POST",
          token: user.token,
          headers: { Prefer: "return=representation" },
          body: { user_id: user.id, artifact_id: parsed.data.artifact_id },
        });
        if (!res.ok) {
          const msg = await res.text();
          return errorResponse(400, "DB_ERROR", msg, requestId, origin);
        }
        const rows = await res.json();
        return jsonResponse({ data: rows[0] }, 201, origin, "no-store");
      }

      // 7. POST /api/comments
      if (route === "/comments") {
        const body = await req.json().catch(() => null);
        const parsed = commentBodySchema.safeParse(body);
        if (!parsed.success) {
          return errorResponse(400, "VALIDATION_ERROR", "Invalid comment payload", requestId, origin, parsed.error.issues);
        }
        const res = await supaFetch("/rest/v1/comments", {
          method: "POST",
          token: user.token,
          headers: { Prefer: "return=representation" },
          body: { user_id: user.id, artifact_id: parsed.data.artifact_id, body: parsed.data.body },
        });
        if (!res.ok) {
          const msg = await res.text();
          return errorResponse(400, "DB_ERROR", msg, requestId, origin);
        }
        const rows = await res.json();
        return jsonResponse({ data: rows[0] }, 201, origin, "no-store");
      }

      // 8. POST /api/submissions (multipart/form-data)
      if (route === "/submissions") {
        const contentType = req.headers.get("content-type") ?? "";
        if (!contentType.includes("multipart/form-data")) {
          return errorResponse(415, "UNSUPPORTED_MEDIA_TYPE", "Expected multipart/form-data", requestId, origin);
        }
        const form = await req.formData();
        const rawPayload = form.get("payload");
        if (typeof rawPayload !== "string") {
          return errorResponse(400, "VALIDATION_ERROR", "Missing 'payload' JSON field", requestId, origin);
        }
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(rawPayload);
        } catch {
          return errorResponse(400, "VALIDATION_ERROR", "Malformed 'payload' JSON", requestId, origin);
        }
        const parsed = submissionPayloadSchema.safeParse(parsedJson);
        if (!parsed.success) {
          return errorResponse(400, "VALIDATION_ERROR", "Invalid submission payload", requestId, origin, parsed.error.issues);
        }

        let imageUrl: string | null = null;
        let imagePublicId: string | null = null;
        const photo = form.get("photo");
        if (photo instanceof File && photo.size > 0) {
          if (!ALLOWED_IMAGE_MIME.has(photo.type)) {
            return errorResponse(400, "INVALID_FILE_TYPE", "Photo must be jpg, png, or webp", requestId, origin);
          }
          if (photo.size > MAX_IMAGE_BYTES) {
            return errorResponse(413, "FILE_TOO_LARGE", "Photo exceeds 10 MB limit", requestId, origin);
          }
          const uploaded = await uploadToCloudinary(photo);
          imageUrl = uploaded.secure_url;
          imagePublicId = uploaded.public_id;
        }

        let modelBucket: string | null = null;
        let modelPath: string | null = null;
        const model = form.get("model");
        if (model instanceof File && model.size > 0) {
          if (!ALLOWED_MODEL_MIME.has(model.type) && !model.name.toLowerCase().endsWith(".glb")) {
            return errorResponse(400, "INVALID_FILE_TYPE", "Model must be a .glb binary", requestId, origin);
          }
          if (model.size > MAX_MODEL_BYTES) {
            return errorResponse(413, "FILE_TOO_LARGE", "Model exceeds 50 MB limit", requestId, origin);
          }
          const objectPath = `submissions/${user.id}/${Date.now()}-${model.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
          const uploadRes = await fetch(`${getEnv("SUPABASE_URL")}/storage/v1/object/models/${objectPath}`, {
            method: "POST",
            headers: {
              apikey: getEnv("SUPABASE_ANON_KEY"),
              Authorization: `Bearer ${user.token}`,
              "Content-Type": "model/gltf-binary",
            },
            body: await model.arrayBuffer(),
          });
          if (!uploadRes.ok) {
            const msg = await uploadRes.text();
            return errorResponse(502, "STORAGE_ERROR", `Model upload failed: ${msg}`, requestId, origin);
          }
          modelBucket = "models";
          modelPath = objectPath;
        }

        const res = await supaFetch("/rest/v1/submissions", {
          method: "POST",
          token: user.token,
          headers: { Prefer: "return=representation" },
          body: {
            user_id: user.id,
            payload: parsed.data,
            image_url: imageUrl,
            image_public_id: imagePublicId,
            model_bucket: modelBucket,
            model_path: modelPath,
            ml_prediction: parsed.data.mlPrediction ?? null,
            status: "pending",
          },
        });
        if (!res.ok) {
          const msg = await res.text();
          return errorResponse(400, "DB_ERROR", msg, requestId, origin);
        }
        const rows = await res.json();
        return jsonResponse({ data: rows[0] }, 201, origin, "no-store");
      }
    }

    // 9. GET /api/submissions/:id (owner only via RLS)
    if (req.method === "GET" && route.startsWith("/submissions/")) {
      const user = await requireUser(req);
      if (!user) {
        return errorResponse(401, "UNAUTHORIZED", "Authentication required", requestId, origin);
      }
      const id = decodeURIComponent(route.slice("/submissions/".length));
      const res = await supaFetch(`/rest/v1/submissions?id=eq.${encodeURIComponent(id)}&select=*`, {
        token: user.token,
      });
      if (!res.ok) {
        return errorResponse(502, "UPSTREAM_ERROR", "Failed to fetch submission", requestId, origin);
      }
      const rows = await res.json();
      if (!rows.length) {
        return errorResponse(404, "NOT_FOUND", "Submission not found or access denied", requestId, origin);
      }
      return jsonResponse({ data: rows[0] }, 200, origin, "no-store");
    }

    return errorResponse(404, "NOT_FOUND", `Route ${req.method} ${route} not found`, requestId, origin);
  } catch (err) {
    console.error(JSON.stringify({ level: "error", requestId, route, error: String(err) }));
    return errorResponse(500, "INTERNAL_ERROR", "Unexpected server error", requestId, origin);
  } finally {
    console.info(JSON.stringify({ level: "info", requestId, method: req.method, route, ms: Date.now() - startedAt }));
  }
}

if (typeof (globalThis as { Deno?: { serve?: unknown } }).Deno?.serve === "function") {
  (globalThis as { Deno: { serve: (handler: (r: Request) => Promise<Response>) => void } }).Deno.serve(handleRequest);
}
