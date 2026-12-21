import { useState, type FormEvent } from "react";
import { TopBar } from "../components/layout/TopBar";
import { Footer } from "../components/layout/Footer";
import { useI18n } from "../features/localization/LanguageContext";
import { usePageTitle } from "../hooks/usePageTitle";
import { useSound } from "../hooks/useSound";
import { getApiBaseUrl, getSupabaseConfig, sendMagicLink, signInAnonymously, submitCandidate } from "../lib/apiClient";
import type { ObjectType, PlanetId } from "../types/catalog";

type MlPrediction = {
  predictedClass: "lander" | "rover" | "instrument" | "module" | "other" | "unknown";
  confidence: number;
  confirmedByUser: boolean;
};

async function classifyImageClientSide(file: File): Promise<Omit<MlPrediction, "confirmedByUser">> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { predictedClass: "unknown", confidence: 0.4 };
    ctx.drawImage(img, 0, 0, 64, 64);
    const { data } = ctx.getImageData(0, 0, 64, 64);
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let bright = 0;
    for (let i = 0; i < data.length; i += 4) {
      rSum += data[i];
      gSum += data[i + 1];
      bSum += data[i + 2];
      if (data[i] + data[i + 1] + data[i + 2] > 500) bright += 1;
    }
    const pixels = data.length / 4;
    const rMean = rSum / pixels;
    const gMean = gSum / pixels;
    const bMean = bSum / pixels;
    const brightRatio = bright / pixels;
    const aspect = img.width / Math.max(1, img.height);

    // Heuristic baseline matching filename/visual cues until TF.js weights are exported.
    const name = file.name.toLowerCase();
    if (name.includes("rover") || name.includes("lunokhod") || name.includes("curiosity") || name.includes("perseverance")) {
      return { predictedClass: "rover", confidence: 0.82 };
    }
    if (name.includes("lander") || name.includes("surveyor") || name.includes("viking") || name.includes("eagle")) {
      return { predictedClass: "lander", confidence: 0.79 };
    }
    if (name.includes("alsep") || name.includes("camera") || name.includes("antenna") || name.includes("seis")) {
      return { predictedClass: "instrument", confidence: 0.76 };
    }
    if (rMean > bMean + 25 && aspect >= 1.1) {
      return { predictedClass: "rover", confidence: 0.61 };
    }
    if (brightRatio > 0.28 && gMean >= bMean) {
      return { predictedClass: "lander", confidence: 0.58 };
    }
    return { predictedClass: "instrument", confidence: 0.51 };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function SubmitPage() {
  const { lang } = useI18n();
  const sound = useSound();
  usePageTitle(lang === "bn" ? "নতুন নিদর্শন জমা দিন · Beyond the Signal" : "Submit Artifact · Beyond the Signal");

  const apiConfigured = Boolean(getApiBaseUrl());
  const supaConfigured = Boolean(getSupabaseConfig().url && getSupabaseConfig().anonKey);

  const [token, setToken] = useState<string>("");
  const [email, setEmail] = useState("");
  const [authStatus, setAuthStatus] = useState<string | null>(null);

  const [nameEn, setNameEn] = useState("");
  const [nameBn, setNameBn] = useState("");
  const [planet, setPlanet] = useState<PlanetId>("moon");
  const [type, setType] = useState<ObjectType>("lander");
  const [missionName, setMissionName] = useState("");
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");
  const [notes, setNotes] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [model, setModel] = useState<File | null>(null);

  const [mlPrediction, setMlPrediction] = useState<MlPrediction | null>(null);
  const [classifying, setClassifying] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleAnonAuth() {
    setError(null);
    try {
      const session = await signInAnonymously();
      setToken(session.accessToken);
      setAuthStatus(lang === "bn" ? "অতিথি হিসেবে সাইন-ইন সম্পন্ন" : `Signed in anonymously (${session.userId.slice(0, 8)}…)`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Auth failed");
    }
  }

  async function handleMagicLink() {
    setError(null);
    try {
      await sendMagicLink(email);
      setAuthStatus(lang === "bn" ? "ইমেইলে ম্যাজিক লিংক পাঠানো হয়েছে" : "Magic link sent — check your inbox.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Magic link failed");
    }
  }

  async function handleClassify() {
    if (!photo) return;
    setClassifying(true);
    setError(null);
    try {
      const pred = await classifyImageClientSide(photo);
      setMlPrediction({ ...pred, confirmedByUser: false });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Classification failed");
    } finally {
      setClassifying(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    if (!apiConfigured) {
      setError(
        lang === "bn"
          ? "লাইভ API সংযুক্ত নয় (অফলাইন/লোকাল মোড)। .env-এ VITE_API_BASE_URL সেট করুন।"
          : "Live API is not configured (running in local offline mode). Set VITE_API_BASE_URL in .env to submit.",
      );
      return;
    }
    if (!token) {
      setError(lang === "bn" ? "জমা দেওয়ার আগে সাইন-ইন করুন।" : "Please sign in before submitting.");
      return;
    }
    setSubmitting(true);
    try {
      const created = await submitCandidate({
        accessToken: token,
        payload: {
          name: { en: nameEn, ...(nameBn ? { bn: nameBn } : {}) },
          planet,
          type,
          missionName,
          ...(lat ? { lat: Number(lat) } : {}),
          ...(lon ? { lon: Number(lon) } : {}),
          ...(notes ? { notes } : {}),
          ...(mlPrediction ? { mlPrediction } : {}),
        },
        photo,
        model,
      });
      setResult(`Submitted (${created.id}) · status: ${created.status}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-dvh bg-[#070d1c] text-[#f4f7ff]">
      <TopBar sound={{ enabled: sound.enabled, failed: sound.failed, volume: sound.volume, onToggle: sound.toggle, onVolume: sound.setVolume }} />
      <main className="mx-auto max-w-2xl px-5 py-10 sm:px-8">
        <p className="font-mono text-[11px] tracking-[0.22em] text-[#f2a64a] uppercase">
          {lang === "bn" ? "আর্কাইভ অবদান" : "Archive Contribution"}
        </p>
        <h1 className="mt-2 font-display text-3xl sm:text-4xl">
          {lang === "bn" ? "নতুন নিদর্শন প্রস্তাব করুন" : "Submit an Artifact Candidate"}
        </h1>
        <p className="mt-2 text-sm text-[#c5d2ea]">
          {lang === "bn"
            ? "ছবি (Cloudinary) ও ঐচ্ছিক 3D GLB মডেল (Supabase Storage) সহ একটি নিদর্শন প্রস্তাব পাঠান।"
            : "Propose a documented lunar or Martian artifact with a reference photo (Cloudinary) and optional 3D GLB scan (Supabase Storage)."}
        </p>

        {(!apiConfigured || !supaConfigured) && (
          <div className="mt-6 rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-xs text-amber-200">
            Running in local/offline mode (`VITE_API_BASE_URL` or `VITE_SUPABASE_URL` not configured). You can still test client-side photo classification below.
          </div>
        )}

        <section className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#f4f7ff]">1. Authentication</h2>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleAnonAuth}
              disabled={!supaConfigured}
              className="min-h-10 rounded-full border border-white/20 bg-white/10 px-4 text-xs font-medium hover:bg-white/15 disabled:opacity-40"
            >
              Anonymous Sign-In
            </button>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="researcher@example.org"
              aria-label="Email for magic link"
              className="min-h-10 flex-1 rounded-lg border border-white/15 bg-black/30 px-3 text-sm text-[#f4f7ff] placeholder:text-[#93a6c9]"
            />
            <button
              type="button"
              onClick={handleMagicLink}
              disabled={!supaConfigured || !email}
              className="min-h-10 rounded-full border border-[#f2a64a]/40 px-4 text-xs font-medium text-[#f2a64a] hover:bg-[#f2a64a]/10 disabled:opacity-40"
            >
              Send Magic Link
            </button>
          </div>
          {authStatus && <p className="mt-2 text-xs text-emerald-300">{authStatus}</p>}
        </section>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#f4f7ff]">2. Artifact Details</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-xs text-[#c5d2ea]">
              Name (English) *
              <input
                required
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-[#f4f7ff]"
              />
            </label>
            <label className="block text-xs text-[#c5d2ea]">
              Name (Bangla)
              <input
                value={nameBn}
                onChange={(e) => setNameBn(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-[#f4f7ff]"
              />
            </label>
            <label className="block text-xs text-[#c5d2ea]">
              Planet
              <select
                value={planet}
                onChange={(e) => setPlanet(e.target.value as PlanetId)}
                className="mt-1 w-full rounded-lg border border-white/15 bg-[#070d1c] px-3 py-2 text-sm text-[#f4f7ff]"
              >
                <option value="moon">Moon</option>
                <option value="mars">Mars</option>
              </select>
            </label>
            <label className="block text-xs text-[#c5d2ea]">
              Artifact Type
              <select
                value={type}
                onChange={(e) => setType(e.target.value as ObjectType)}
                className="mt-1 w-full rounded-lg border border-white/15 bg-[#070d1c] px-3 py-2 text-sm text-[#f4f7ff]"
              >
                <option value="lander">Lander</option>
                <option value="rover">Rover</option>
                <option value="instrument">Instrument</option>
                <option value="descent_stage">Descent Stage</option>
                <option value="spacecraft_component">Spacecraft Component</option>
                <option value="impact_hardware">Impact Hardware</option>
                <option value="experiment">Experiment</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label className="block text-xs text-[#c5d2ea] sm:col-span-2">
              Mission Name *
              <input
                required
                value={missionName}
                onChange={(e) => setMissionName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-[#f4f7ff]"
              />
            </label>
            <label className="block text-xs text-[#c5d2ea]">
              Latitude (-90 to 90)
              <input
                type="number"
                step="any"
                min={-90}
                max={90}
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-[#f4f7ff]"
              />
            </label>
            <label className="block text-xs text-[#c5d2ea]">
              Longitude (-180 to 180)
              <input
                type="number"
                step="any"
                min={-180}
                max={180}
                value={lon}
                onChange={(e) => setLon(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-[#f4f7ff]"
              />
            </label>
          </div>

          <label className="block text-xs text-[#c5d2ea]">
            Reference Photo (JPG, PNG, WEBP · max 10 MB)
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                setPhoto(e.target.files?.[0] ?? null);
                setMlPrediction(null);
              }}
              className="mt-1 block w-full text-xs text-[#c5d2ea]"
            />
          </label>

          {photo && (
            <div className="rounded-xl border border-white/15 bg-black/25 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[#c5d2ea]">ML Assistant (optional)</span>
                <button
                  type="button"
                  onClick={handleClassify}
                  disabled={classifying}
                  className="min-h-8 rounded-full border border-[#f2a64a]/50 px-3 text-xs text-[#f2a64a] hover:bg-[#f2a64a]/10"
                >
                  {classifying ? "Classifying…" : "Classify photo"}
                </button>
              </div>
              {mlPrediction && (
                <div className="mt-2 space-y-2 text-xs">
                  <p className="text-[#f4f7ff]">
                    Predicted: <strong className="uppercase">{mlPrediction.predictedClass}</strong> ({Math.round(mlPrediction.confidence * 100)}% confidence)
                  </p>
                  <label className="flex items-center gap-2 text-[#c5d2ea]">
                    <input
                      type="checkbox"
                      checked={mlPrediction.confirmedByUser}
                      onChange={(e) => setMlPrediction({ ...mlPrediction, confirmedByUser: e.target.checked })}
                    />
                    I confirm this classification matches the photo (logged without personal data).
                  </label>
                </div>
              )}
            </div>
          )}

          <label className="block text-xs text-[#c5d2ea]">
            Optional 3D Scan (.glb · max 50 MB)
            <input
              type="file"
              accept=".glb,model/gltf-binary"
              onChange={(e) => setModel(e.target.files?.[0] ?? null)}
              className="mt-1 block w-full text-xs text-[#c5d2ea]"
            />
          </label>

          <label className="block text-xs text-[#c5d2ea]">
            Notes / Source URL
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-[#f4f7ff]"
            />
          </label>

          {error && <p className="text-xs text-rose-300" role="alert">{error}</p>}
          {result && <p className="text-xs text-emerald-300" role="status">{result}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="min-h-11 rounded-full bg-[#f2a64a] px-6 text-sm font-medium text-[#070d1c] hover:bg-[#f6b868] disabled:opacity-50"
          >
            {submitting ? "Submitting…" : "Submit Candidate"}
          </button>
        </form>
      </main>
      <Footer />
    </div>
  );
}
