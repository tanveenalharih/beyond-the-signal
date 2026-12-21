import { useEffect, useState } from "react";
import { LuRefreshCw } from "react-icons/lu";
import type { DataSourceMode } from "../../lib/apiClient";

function isDebugVisible(): boolean {
  try {
    const qs = new URLSearchParams(window.location.search);
    if (qs.get("debug") === "1") return true;
    return localStorage.getItem("bts-debug") === "1";
  } catch {
    return false;
  }
}

export function DataSourceBadge({
  source,
  loading,
  error,
  onRetry,
  lang,
}: {
  source: DataSourceMode;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  lang: "en" | "bn";
}) {
  const [debug, setDebug] = useState(isDebugVisible);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && e.key.toLowerCase() === "d") {
        setDebug((prev) => {
          const next = !prev;
          try {
            localStorage.setItem("bts-debug", next ? "1" : "0");
          } catch {
            /* ignore storage errors */
          }
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!debug && !loading && !error) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-auto flex items-center gap-2 rounded-full border border-white/15 bg-[#070d1c]/85 px-3 py-1 text-[11px] text-[#c5d2ea] backdrop-blur-md"
    >
      {loading ? (
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#f2a64a]" />
          {lang === "bn" ? "তালিকা লোড হচ্ছে…" : "Syncing catalog…"}
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 font-mono uppercase tracking-wider">
          <span className={`h-2 w-2 rounded-full ${source === "live" ? "bg-emerald-400" : "bg-[#93a6c9]"}`} />
          {source === "live" ? "live api" : "local fallback"}
        </span>
      )}
      {error && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-7 items-center gap-1 rounded-full border border-white/15 px-2 py-0.5 text-[10px] text-[#f4f7ff] hover:bg-white/10"
        >
          <LuRefreshCw className="h-3 w-3" />
          {lang === "bn" ? "আবার চেষ্টা" : "Retry"}
        </button>
      )}
    </div>
  );
}
