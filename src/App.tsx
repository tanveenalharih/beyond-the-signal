import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { catalogIssues } from "./data/catalog";
import { LanguageProvider, useI18n } from "./features/localization/LanguageContext";
import { AboutPage } from "./routes/AboutPage";
import { LandingPage } from "./routes/LandingPage";

// Lazy-load 3D globe, Hall of Relics, Story Mode, and Submission routes to keep initial bundle lean.
const ExplorePage = lazy(() => import("./routes/ExplorePage").then((m) => ({ default: m.ExplorePage })));
const RelicsPage = lazy(() => import("./routes/RelicsPage").then((m) => ({ default: m.RelicsPage })));
const ShowcasePage = lazy(() => import("./routes/ShowcasePage").then((m) => ({ default: m.ShowcasePage })));
const SubmitPage = lazy(() => import("./routes/SubmitPage").then((m) => ({ default: m.SubmitPage })));
const StoryModePage = lazy(() => import("./routes/StoryModePage"));
const StorySelectPage = lazy(() => import("./routes/StorySelectPage"));
const PlanetStoryPage = lazy(() => import("./routes/PlanetStoryPage"));

function RouteFallback() {
  const { t } = useI18n();
  return (
    <main className="grid min-h-dvh place-items-center bg-[#05080f]" aria-busy="true">
      <p className="story-kicker text-[#93a6c9]">{t.story.title}</p>
    </main>
  );
}

function DataGate() {
  const { t } = useI18n();
  if (catalogIssues.length > 0) {
    return (
      <main className="mx-auto max-w-2xl p-8">
        <h1 className="font-display text-4xl">{t.dataError}</h1>
        <ul className="mt-4 space-y-2 text-sm">
          {catalogIssues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      </main>
    );
  }
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route
        path="/story"
        element={
          <Suspense fallback={<RouteFallback />}>
            <StorySelectPage />
          </Suspense>
        }
      />
      <Route
        path="/story/chronicle"
        element={
          <Suspense fallback={<RouteFallback />}>
            <StoryModePage />
          </Suspense>
        }
      />
      <Route
        path="/story/:planet"
        element={
          <Suspense fallback={<RouteFallback />}>
            <PlanetStoryPage />
          </Suspense>
        }
      />
      <Route
        path="/explore/:planet"
        element={
          <Suspense fallback={<RouteFallback />}>
            <ExplorePage />
          </Suspense>
        }
      />
      <Route
        path="/relics"
        element={
          <Suspense fallback={<RouteFallback />}>
            <RelicsPage />
          </Suspense>
        }
      />
      <Route
        path="/showcase"
        element={
          <Suspense fallback={<RouteFallback />}>
            <ShowcasePage />
          </Suspense>
        }
      />
      <Route
        path="/submit"
        element={
          <Suspense fallback={<RouteFallback />}>
            <SubmitPage />
          </Suspense>
        }
      />
      <Route path="/about" element={<AboutPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <BrowserRouter>
        <DataGate />
      </BrowserRouter>
    </LanguageProvider>
  );
}
