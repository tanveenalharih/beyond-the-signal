import { getApiBaseUrl } from "./apiClient";

export type NasaImageItem = {
  nasaId: string;
  title: string;
  description: string;
  dateCreated: string | null;
  center: string;
  imageUrl: string | null;
  recordUrl: string;
};

export type NasaApodItem = {
  title: string;
  date: string;
  explanation: string;
  mediaType: string;
  url: string;
  hdurl: string | null;
  copyright: string;
  recordUrl: string;
};

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour client cache

function readCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts: number; data: T };
    if (Date.now() - parsed.ts > CACHE_TTL_MS) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function writeCache<T>(key: string, data: T) {
  try {
    localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    /* ignore storage quota errors */
  }
}

export const LOCAL_NASA_FALLBACK: NasaImageItem[] = [
  {
    nasaId: "as11-40-5903",
    title: "Buzz Aldrin on the Moon (Apollo 11)",
    description: "Archival local fallback record from the NASA Image and Video Library.",
    dateCreated: "1969-07-20",
    center: "JSC",
    imageUrl: "/images/story/aldrin-on-moon.jpg",
    recordUrl: "https://images.nasa.gov/details/as11-40-5903",
  },
  {
    nasaId: "PIA00381",
    title: "Viking 1 First Surface Photograph on Mars",
    description: "Archival local fallback record from NASA/JPL.",
    dateCreated: "1976-07-20",
    center: "JPL",
    imageUrl: "/images/viking-1-lander.jpg",
    recordUrl: "https://images.nasa.gov/details/PIA00381",
  },
];

export async function fetchNasaImages(query = "apollo lunar module", limit = 4): Promise<{ items: NasaImageItem[]; live: boolean }> {
  const cacheKey = `bts-nasa-img:${query}:${limit}`;
  const cached = readCache<NasaImageItem[]>(cacheKey);
  if (cached) return { items: cached, live: true };

  const base = getApiBaseUrl();
  const endpoint = base
    ? `${base}/api/nasa/images?q=${encodeURIComponent(query)}&limit=${limit}`
    : `https://images-api.nasa.gov/search?q=${encodeURIComponent(query)}&media_type=image&page_size=${limit}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(endpoint, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    if (base) {
      const json = (await res.json()) as { data: NasaImageItem[] };
      writeCache(cacheKey, json.data);
      return { items: json.data, live: true };
    }

    const raw = (await res.json()) as {
      collection?: {
        items?: Array<{
          data?: Array<{ nasa_id?: string; title?: string; description?: string; date_created?: string; center?: string }>;
          links?: Array<{ href?: string }>;
        }>;
      };
    };
    const items: NasaImageItem[] = (raw.collection?.items ?? []).slice(0, limit).map((item) => {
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
    writeCache(cacheKey, items);
    return { items, live: true };
  } catch {
    return { items: LOCAL_NASA_FALLBACK, live: false };
  }
}

export async function fetchNasaApod(): Promise<{ apod: NasaApodItem | null; live: boolean }> {
  const cacheKey = "bts-nasa-apod";
  const cached = readCache<NasaApodItem>(cacheKey);
  if (cached) return { apod: cached, live: true };

  const base = getApiBaseUrl();
  if (!base) return { apod: null, live: false };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${base}/api/nasa/apod`, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { data: NasaApodItem };
    writeCache(cacheKey, json.data);
    return { apod: json.data, live: true };
  } catch {
    return { apod: null, live: false };
  }
}
