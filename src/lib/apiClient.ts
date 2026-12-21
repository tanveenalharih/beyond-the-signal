import type { Artifact, ObjectStatus, ObjectType, PlanetId, Precision, TimelineEvent } from "../types/catalog";

export type DataSourceMode = "live" | "local";

export type ApiArtifactRow = {
  id: string;
  name_en: string;
  name_bn: string;
  planet: PlanetId;
  type: ObjectType;
  status: ObjectStatus;
  mission_id: string;
  precision: Precision;
  lat: number;
  lon: number;
  coordinate_system: string;
  location_name: string;
  region?: string | null;
  location_source_id: string;
  summary_en: string;
  summary_bn: string;
  story_en: Artifact["story"]["en"];
  story_bn: Artifact["story"]["bn"];
  significance_en: string;
  significance_bn: string;
  artifact_sources?: Array<{ source_id: string }>;
  artifact_images?: Array<{
    sort_order: number;
    images: {
      id: string;
      url: string;
      local_fallback_url: string;
      alt_en: string;
      alt_bn: string;
      credit: string;
      source_id: string;
      image_type: string;
    } | null;
  }>;
};

export type ApiEventRow = {
  id: string;
  object_id: string;
  mission_id: string;
  date: string;
  kind: TimelineEvent["kind"];
  label_en: string;
  label_bn: string;
  description_en: string;
  description_bn: string;
};

export function getApiBaseUrl(): string {
  return (import.meta.env?.VITE_API_BASE_URL ?? "").trim().replace(/\/$/, "");
}

export function getSupabaseConfig(): { url: string; anonKey: string } {
  return {
    url: (import.meta.env?.VITE_SUPABASE_URL ?? "").trim().replace(/\/$/, ""),
    anonKey: (import.meta.env?.VITE_SUPABASE_ANON_KEY ?? "").trim(),
  };
}

export function mapApiArtifact(row: ApiArtifactRow): Artifact {
  const images = (row.artifact_images ?? [])
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .flatMap((entry) => {
      if (!entry.images) return [];
      const img = entry.images;
      return [
        {
          id: img.id,
          url: img.url || img.local_fallback_url,
          alt: { en: img.alt_en, bn: img.alt_bn },
          credit: img.credit,
          sourceId: img.source_id,
          type: img.image_type,
        },
      ];
    });

  return {
    id: row.id,
    name: { en: row.name_en, bn: row.name_bn },
    planet: row.planet,
    type: row.type,
    status: row.status,
    missionId: row.mission_id,
    location: {
      planet: row.planet,
      latitude: row.lat,
      longitude: row.lon,
      coordinateSystem: row.coordinate_system,
      precision: row.precision,
      locationName: row.location_name,
      ...(row.region ? { region: row.region } : {}),
      sourceId: row.location_source_id,
    },
    summary: { en: row.summary_en, bn: row.summary_bn },
    story: { en: row.story_en, bn: row.story_bn },
    significance: { en: row.significance_en, bn: row.significance_bn },
    sources: (row.artifact_sources ?? []).map((s) => s.source_id),
    images,
  };
}

export function mapApiEvent(row: ApiEventRow): TimelineEvent {
  return {
    id: row.id,
    objectId: row.object_id,
    missionId: row.mission_id,
    date: row.date,
    kind: row.kind,
    label: { en: row.label_en, bn: row.label_bn },
    description: { en: row.description_en, bn: row.description_bn },
  };
}

export async function fetchApiArtifacts(params: {
  planet?: PlanetId;
  type?: ObjectType;
  status?: ObjectStatus;
  precision?: Precision;
  q?: string;
  page?: number;
  limit?: number;
  signal?: AbortSignal;
}): Promise<{ items: Artifact[]; total: number }> {
  const base = getApiBaseUrl();
  if (!base) throw new Error("API base URL is not configured");

  const qs = new URLSearchParams();
  if (params.planet) qs.set("planet", params.planet);
  if (params.type) qs.set("type", params.type);
  if (params.status) qs.set("status", params.status);
  if (params.precision) qs.set("precision", params.precision);
  if (params.q) qs.set("q", params.q);
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));

  const res = await fetch(`${base}/api/artifacts?${qs.toString()}`, { signal: params.signal });
  if (!res.ok) throw new Error(`API error (${res.status})`);
  const json = (await res.json()) as { data: ApiArtifactRow[]; pagination?: { total: number } };
  return {
    items: json.data.map(mapApiArtifact),
    total: json.pagination?.total ?? json.data.length,
  };
}

export async function fetchApiTimeline(planet?: PlanetId, signal?: AbortSignal): Promise<TimelineEvent[]> {
  const base = getApiBaseUrl();
  if (!base) throw new Error("API base URL is not configured");
  const qs = planet ? `?planet=${planet}` : "";
  const res = await fetch(`${base}/api/timeline${qs}`, { signal });
  if (!res.ok) throw new Error(`Timeline API error (${res.status})`);
  const json = (await res.json()) as { data: ApiEventRow[] };
  return json.data.map(mapApiEvent);
}

export async function signInAnonymously(): Promise<{ accessToken: string; userId: string }> {
  const { url, anonKey } = getSupabaseConfig();
  if (!url || !anonKey) throw new Error("Supabase client credentials are not configured");
  const res = await fetch(`${url}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  if (!res.ok) throw new Error(`Anonymous sign-in failed (${res.status})`);
  const data = (await res.json()) as { access_token: string; user: { id: string } };
  return { accessToken: data.access_token, userId: data.user.id };
}

export async function sendMagicLink(email: string): Promise<void> {
  const { url, anonKey } = getSupabaseConfig();
  if (!url || !anonKey) throw new Error("Supabase client credentials are not configured");
  const res = await fetch(`${url}/auth/v1/magiclink`, {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  if (!res.ok) throw new Error(`Magic link request failed (${res.status})`);
}

export async function submitCandidate(input: {
  accessToken: string;
  payload: Record<string, unknown>;
  photo?: File | null;
  model?: File | null;
}): Promise<{ id: string; status: string; image_url?: string | null }> {
  const base = getApiBaseUrl();
  if (!base) throw new Error("API base URL is not configured");
  const form = new FormData();
  form.append("payload", JSON.stringify(input.payload));
  if (input.photo) form.append("photo", input.photo);
  if (input.model) form.append("model", input.model);

  const res = await fetch(`${base}/api/submissions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${input.accessToken}` },
    body: form,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Submission failed (${res.status}): ${text}`);
  }
  const json = (await res.json()) as { data: { id: string; status: string; image_url?: string | null } };
  return json.data;
}
