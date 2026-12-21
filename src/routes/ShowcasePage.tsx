import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { LuArrowLeft, LuArrowRight, LuBox, LuExternalLink, LuList, LuSearch } from "react-icons/lu";
import { Footer } from "../components/layout/Footer";
import { TopBar } from "../components/layout/TopBar";
import { ShowcaseStage } from "../components/showcase/ShowcaseStage";
import { artifactModels, relicGroups, type ArtifactModel } from "../data/artifactModels";
import { catalog } from "../data/catalog";
import { useI18n } from "../features/localization/LanguageContext";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion";
import { usePageTitle } from "../hooks/usePageTitle";
import { useSound } from "../hooks/useSound";

const FEATURED_IDS = [
  "apollo-12-s-band-antenna",
  "surveyor-3-lunar-lander",
  "luna-16-lander",
  "lunokhod-1-rover",
];

function modelStorageUrl(localPath: string): string {
  const supaUrl = (import.meta.env?.VITE_SUPABASE_URL ?? "").trim().replace(/\/$/, "");
  if (!supaUrl) return localPath;
  const filename = localPath.split("/").pop();
  return filename ? `${supaUrl}/storage/v1/object/public/models/artifacts/${filename}` : localPath;
}

export function ShowcasePage() {
  const { t, lang } = useI18n();
  const reduced = usePrefersReducedMotion();
  const sound = useSound();
  const [searchParams, setSearchParams] = useSearchParams();

  usePageTitle(lang === "bn" ? "৩ডি নকশা প্রদর্শনী · Beyond the Signal" : "3D Design Showcase · Beyond the Signal");

  const [groupFilter, setGroupFilter] = useState<string>(() => searchParams.get("group") ?? "all");
  const [missionFilter, setMissionFilter] = useState<string>(() => searchParams.get("mission") ?? "all");
  const [query, setQuery] = useState<string>(() => searchParams.get("q") ?? "");
  const [viewMode, setViewMode] = useState<"3d" | "list">("3d");
  const [selectedId, setSelectedId] = useState<string>(() => searchParams.get("model") ?? artifactModels[0].id);

  const missions = useMemo(
    () => Array.from(new Set(artifactModels.map((m) => m.mission.en))).sort(),
    [],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return artifactModels.filter((m) => {
      if (groupFilter !== "all" && m.group !== groupFilter) return false;
      if (missionFilter !== "all" && m.mission.en !== missionFilter) return false;
      if (!q) return true;
      return (
        m.name.en.toLowerCase().includes(q) ||
        m.name.bn.toLowerCase().includes(q) ||
        m.mission.en.toLowerCase().includes(q) ||
        m.mission.bn.toLowerCase().includes(q) ||
        m.kind.en.toLowerCase().includes(q) ||
        m.description.en.toLowerCase().includes(q)
      );
    });
  }, [groupFilter, missionFilter, query]);

  const activeIndex = Math.max(0, filtered.findIndex((m) => m.id === selectedId));
  const activeModel: ArtifactModel | null = filtered[activeIndex] ?? filtered[0] ?? null;
  const activeGroup = activeModel ? relicGroups.find((g) => g.id === activeModel.group) ?? null : null;
  const linkedArtifact = activeModel
    ? activeModel.objectIds.map((id) => catalog.objects.find((o) => o.id === id)).find(Boolean) ?? null
    : null;
  const featured = useMemo(
    () => FEATURED_IDS.map((id) => artifactModels.find((m) => m.id === id)).filter((m): m is ArtifactModel => Boolean(m)),
    [],
  );

  useEffect(() => {
    const next = new URLSearchParams();
    if (activeModel) next.set("model", activeModel.id);
    if (groupFilter !== "all") next.set("group", groupFilter);
    if (missionFilter !== "all") next.set("mission", missionFilter);
    if (query.trim()) next.set("q", query.trim());
    setSearchParams(next, { replace: true });
  }, [activeModel, groupFilter, missionFilter, query, setSearchParams]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (!filtered.length) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        setSelectedId(filtered[(activeIndex + 1) % filtered.length].id);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setSelectedId(filtered[(activeIndex - 1 + filtered.length) % filtered.length].id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filtered, activeIndex]);

  const step = (dir: 1 | -1) => {
    if (!filtered.length) return;
    setSelectedId(filtered[(activeIndex + dir + filtered.length) % filtered.length].id);
  };

  return (
    <div className="min-h-dvh bg-[#070d1c] text-[#f4f7ff]">
      <TopBar sound={{ enabled: sound.enabled, failed: sound.failed, volume: sound.volume, onToggle: sound.toggle, onVolume: sound.setVolume }} />
      <main className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[11px] tracking-[0.22em] text-[#f2a64a] uppercase">
              {lang === "bn" ? "২৯টি স্ক্যান করা হার্ডওয়্যার" : "29 Scanned Hardware Models"}
            </p>
            <h1 className="mt-1 font-display text-3xl sm:text-4xl">
              {lang === "bn" ? "৩ডি নকশা প্রদর্শনী" : "3D Design Showcase"}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode("3d")}
              aria-pressed={viewMode === "3d"}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-4 text-xs ${viewMode === "3d" ? "border-[#f2a64a] bg-[#f2a64a]/15 text-[#f4f7ff]" : "border-white/15 text-[#c5d2ea]"}`}
            >
              <LuBox className="h-3.5 w-3.5" />
              {lang === "bn" ? "৩ডি দর্শক" : "3D Stage"}
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              aria-pressed={viewMode === "list"}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-4 text-xs ${viewMode === "list" ? "border-[#f2a64a] bg-[#f2a64a]/15 text-[#f4f7ff]" : "border-white/15 text-[#c5d2ea]"}`}
            >
              <LuList className="h-3.5 w-3.5" />
              {lang === "bn" ? "তালিকা" : "Accessible List"}
            </button>
            <Link to="/relics" className="inline-flex min-h-10 items-center rounded-full border border-white/15 px-4 text-xs text-[#c5d2ea] hover:text-[#f4f7ff]">
              {t.hallOfRelics}
            </Link>
          </div>
        </div>

        {/* Featured Strip */}
        <section className="mt-6" aria-label={lang === "bn" ? "বিশেষ প্রদর্শনী" : "Featured Models"}>
          <h2 className="font-mono text-[11px] tracking-[0.2em] text-[#93a6c9] uppercase">
            {lang === "bn" ? "বিশেষ মডেল" : "Featured"}
          </h2>
          <div className="mt-2.5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {featured.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setGroupFilter("all");
                  setMissionFilter("all");
                  setQuery("");
                  setSelectedId(m.id);
                  setViewMode("3d");
                }}
                className={`rounded-xl border p-3.5 text-left transition ${activeModel?.id === m.id ? "border-[#f2a64a] bg-[#f2a64a]/10" : "border-white/10 bg-white/[0.03] hover:border-white/25"}`}
              >
                <p className="font-mono text-[10px] tracking-wider text-[#f2a64a] uppercase">{m.mission[lang]}</p>
                <p className="mt-1 text-sm font-medium text-[#f4f7ff]">{m.name[lang]}</p>
                <p className="mt-0.5 text-xs text-[#93a6c9]">{m.kind[lang]}</p>
              </button>
            ))}
          </div>
        </section>

        {/* Active 3D Inspector */}
        {viewMode === "3d" && activeModel && (
          <section className="mt-8 grid gap-6 lg:grid-cols-[1.35fr_1fr]">
            <ShowcaseStage
              url={activeModel.file}
              fallbackUrl={linkedArtifact?.images[0]?.url}
              title={activeModel.name[lang]}
              reducedMotion={reduced}
              lang={lang}
            />
            <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-white/[0.03] p-5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-[#f2a64a]/40 bg-[#f2a64a]/10 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#f2a64a]">
                    {activeModel.mission[lang]}
                  </span>
                  <span className="rounded-full border border-white/15 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#c5d2ea]">
                    {activeGroup?.title[lang]}
                  </span>
                  {(activeModel.provisional || activeGroup?.provisional) && (
                    <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2.5 py-0.5 text-[10px] text-amber-200">
                      {lang === "bn" ? "পরিচয় অনিশ্চিত" : "Provisional ID"}
                    </span>
                  )}
                </div>
                <h2 className="mt-3 font-display text-2xl text-[#f4f7ff]">{activeModel.name[lang]}</h2>
                <p className="mt-1 text-xs text-[#93a6c9]">{activeModel.kind[lang]}</p>
                <p className="mt-3 text-sm leading-6 text-[#c5d2ea]">{activeModel.description[lang]}</p>
                <p className="mt-3 text-xs leading-5 text-[#93a6c9]">{activeModel.significance[lang]}</p>

                {linkedArtifact && (
                  <div className="mt-4 rounded-xl border border-white/10 bg-black/25 p-3 text-xs text-[#c5d2ea]">
                    <p className="font-mono text-[10px] tracking-wider text-[#93a6c9] uppercase">
                      {lang === "bn" ? "স্থানাঙ্ক ও অবস্থান" : "Catalog Provenance"}
                    </p>
                    <p className="mt-1">
                      {linkedArtifact.location.locationName} ({linkedArtifact.location.latitude.toFixed(2)}°, {linkedArtifact.location.longitude.toFixed(2)}°) ·{" "}
                      <Link to={`/explore/${linkedArtifact.planet}?object=${linkedArtifact.id}`} className="text-[#f2a64a] underline underline-offset-2">
                        {lang === "bn" ? "গোলকে দেখুন" : "View on globe"}
                      </Link>
                    </p>
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-3 text-xs">
                  <a
                    href={activeModel.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#f2a64a] hover:underline"
                  >
                    {activeModel.sourceLabel[lang]}
                    <LuExternalLink className="h-3 w-3" />
                  </a>
                  <a
                    href={modelStorageUrl(activeModel.file)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#93a6c9] hover:text-[#f4f7ff]"
                  >
                    GLB ({activeModel.file.split("/").pop()})
                  </a>
                </div>
              </div>

              <div className="mt-6 flex items-center justify-between border-t border-white/10 pt-4">
                <button
                  type="button"
                  onClick={() => step(-1)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-white/15 px-4 text-xs hover:bg-white/10"
                >
                  <LuArrowLeft className="h-3.5 w-3.5" />
                  {t.previousObject}
                </button>
                <span className="font-mono text-xs text-[#93a6c9]">
                  {activeIndex + 1} / {filtered.length}
                </span>
                <button
                  type="button"
                  onClick={() => step(1)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-white/15 px-4 text-xs hover:bg-white/10"
                >
                  {t.nextObject}
                  <LuArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Filters & Search */}
        <section className="mt-8 rounded-2xl border border-white/10 bg-white/[0.02] p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="relative block">
              <span className="sr-only">{t.searchLabel}</span>
              <LuSearch className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[#93a6c9]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={lang === "bn" ? "মডেল বা অভিযান খুঁজুন…" : "Search 29 models or missions…"}
                className="min-h-10 w-full rounded-lg border border-white/15 bg-black/30 pr-3 pl-9 text-sm text-[#f4f7ff] placeholder:text-[#93a6c9]"
              />
            </label>
            <select
              aria-label="Filter by group"
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="min-h-10 rounded-lg border border-white/15 bg-[#070d1c] px-3 text-sm text-[#f4f7ff]"
            >
              <option value="all">{lang === "bn" ? "সব প্রদর্শনী দল" : "All groups"} ({artifactModels.length})</option>
              {relicGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.title[lang]}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by mission"
              value={missionFilter}
              onChange={(e) => setMissionFilter(e.target.value)}
              className="min-h-10 rounded-lg border border-white/15 bg-[#070d1c] px-3 text-sm text-[#f4f7ff]"
            >
              <option value="all">{t.allMissions}</option>
              {missions.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </section>

        {/* Scannable Model Index (All 29 reachable) */}
        <section className="mt-6" aria-label="Model Index">
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-white/10 p-8 text-center text-sm text-[#93a6c9]">
              {t.noObjects}
            </div>
          ) : (
            <div className={viewMode === "list" ? "space-y-2" : "grid gap-3 sm:grid-cols-2 lg:grid-cols-3"}>
              {filtered.map((m) => {
                const isSelected = activeModel?.id === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(m.id);
                      if (viewMode === "list") setViewMode("3d");
                    }}
                    className={`w-full rounded-xl border p-4 text-left transition ${isSelected ? "border-[#f2a64a] bg-[#f2a64a]/10" : "border-white/10 bg-white/[0.02] hover:border-white/25"}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] tracking-wider text-[#f2a64a] uppercase">{m.mission[lang]}</span>
                      <span className="font-mono text-[10px] text-[#93a6c9]">{m.file.split("/").pop()}</span>
                    </div>
                    <p className="mt-1 text-sm font-medium text-[#f4f7ff]">{m.name[lang]}</p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-[#93a6c9]">{m.description[lang]}</p>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </main>
      <Footer />
    </div>
  );
}
