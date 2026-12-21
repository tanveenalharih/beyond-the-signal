import { useEffect, useState } from "react";
import { LuExternalLink } from "react-icons/lu";
import { fetchNasaApod, fetchNasaImages, LOCAL_NASA_FALLBACK, type NasaApodItem, type NasaImageItem } from "../../lib/nasaApi";

export function NasaEnrichmentPanel({ lang }: { lang: "en" | "bn" }) {
  const [images, setImages] = useState<NasaImageItem[]>(LOCAL_NASA_FALLBACK);
  const [liveImages, setLiveImages] = useState(false);
  const [apod, setApod] = useState<NasaApodItem | null>(null);

  useEffect(() => {
    let active = true;
    fetchNasaImages("apollo lunar surface", 3).then((res) => {
      if (!active) return;
      setImages(res.items);
      setLiveImages(res.live);
    });
    fetchNasaApod().then((res) => {
      if (!active) return;
      setApod(res.apod);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="mt-10 rounded-2xl border border-white/10 bg-white/[0.02] p-5" aria-label="NASA Live Enrichment">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl text-[#f4f7ff]">
          {lang === "bn" ? "নাসা আর্কাইভ থেকে সরাসরি চিত্র" : "NASA Open Archive Enrichment"}
        </h2>
        <span className="font-mono text-[10px] tracking-wider text-[#93a6c9] uppercase">
          {liveImages ? "live · images-api.nasa.gov" : "local fallback"}
        </span>
      </div>
      <p className="mt-1 text-xs text-[#93a6c9]">
        {lang === "bn"
          ? "মূল তালিকা অফলাইনেও সম্পূর্ণ থাকে; অনলাইন থাকলে নাসার উন্মুক্ত আর্কাইভ থেকে অতিরিক্ত নথি যুক্ত হয়।"
          : "Curated local catalog remains authoritative; live NASA records enrich this archive when online and degrade gracefully offline."}
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {images.map((item) => (
          <a
            key={item.nasaId || item.title}
            href={item.recordUrl}
            target="_blank"
            rel="noreferrer"
            className="group overflow-hidden rounded-xl border border-white/10 bg-black/25 transition hover:border-white/25"
          >
            {item.imageUrl && (
              <img src={item.imageUrl} alt={item.title} loading="lazy" className="h-32 w-full object-cover opacity-90 transition group-hover:opacity-100" />
            )}
            <div className="p-3">
              <p className="line-clamp-1 text-xs font-medium text-[#f4f7ff]">{item.title}</p>
              <p className="mt-1 inline-flex items-center gap-1 font-mono text-[10px] text-[#f2a64a]">
                {item.nasaId || item.center} <LuExternalLink className="h-2.5 w-2.5" />
              </p>
            </div>
          </a>
        ))}
      </div>

      {apod && apod.mediaType === "image" && (
        <div className="mt-4 flex flex-col gap-3 rounded-xl border border-white/10 bg-black/25 p-3 sm:flex-row sm:items-center">
          <img src={apod.url} alt={apod.title} loading="lazy" className="h-20 w-28 rounded-lg object-cover" />
          <div className="min-w-0 flex-1">
            <p className="font-mono text-[10px] tracking-wider text-[#f2a64a] uppercase">NASA APOD · {apod.date}</p>
            <p className="truncate text-sm font-medium text-[#f4f7ff]">{apod.title}</p>
            <a href={apod.recordUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-[#93a6c9] hover:text-[#f4f7ff]">
              {apod.copyright} <LuExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      )}
    </section>
  );
}
