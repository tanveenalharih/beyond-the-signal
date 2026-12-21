import { ContactShadows, OrbitControls, useGLTF, useProgress } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { LuBox, LuRefreshCw, LuRotateCw } from "react-icons/lu";
import { webglAvailable } from "../planet/PlanetScene";

type ErrorBoundaryProps = {
  resetKey: string;
  fallback: ReactNode;
  children: ReactNode;
};

class ModelErrorBoundary extends Component<ErrorBoundaryProps, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidUpdate(prev: ErrorBoundaryProps) {
    if (prev.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }
  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

function FramedGlb({ url, fit = 2.2 }: { url: string; fit?: number }) {
  const { scene } = useGLTF(url);
  const prepared = useMemo(() => {
    const clone = scene.clone(true);
    const box = new THREE.Box3().setFromObject(clone);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const scale = fit / maxDim;
    clone.scale.setScalar(scale);
    clone.position.set(-center.x * scale, -box.min.y * scale - (size.y * scale) / 2, -center.z * scale);
    clone.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        node.castShadow = true;
        node.receiveShadow = true;
      }
    });
    return { object: clone, bottomY: -(size.y * scale) / 2 };
  }, [scene, fit]);

  return (
    <group>
      <primitive object={prepared.object} />
      <ContactShadows position={[0, prepared.bottomY - 0.02, 0]} opacity={0.45} scale={5} blur={2.2} far={3} />
    </group>
  );
}

function LoadingOverlay({ lang }: { lang: "en" | "bn" }) {
  const { progress } = useProgress();
  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center bg-[#070d1c]/70 backdrop-blur-sm">
      <div className="text-center">
        <p className="font-mono text-xs tracking-widest text-[#f2a64a] uppercase">
          {lang === "bn" ? "৩ডি মডেল লোড হচ্ছে" : "Loading 3D Scan"} · {Math.round(progress)}%
        </p>
        <div className="mt-2 h-1 w-40 overflow-hidden rounded-full bg-white/10">
          <div className="h-full bg-[#f2a64a] transition-all" style={{ width: `${Math.max(8, progress)}%` }} />
        </div>
      </div>
    </div>
  );
}

export function ShowcaseStage({
  url,
  fallbackUrl,
  title,
  reducedMotion,
  lang,
}: {
  url: string;
  fallbackUrl?: string;
  title: string;
  reducedMotion: boolean;
  lang: "en" | "bn";
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(true);
  const [autoRotate, setAutoRotate] = useState(!reducedMotion);
  const [resetNonce, setResetNonce] = useState(0);
  const [webgl] = useState(webglAvailable);

  useEffect(() => {
    if (reducedMotion) setAutoRotate(false);
  }, [reducedMotion]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.05 });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const fallbackView = (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      {fallbackUrl ? (
        <img src={fallbackUrl} alt={title} className="max-h-60 rounded-xl object-contain opacity-90" />
      ) : (
        <LuBox className="h-10 w-10 text-[#93a6c9]" />
      )}
      <p className="text-sm text-[#c5d2ea]">
        {lang === "bn"
          ? "এই মুহূর্তে ৩ডি দৃশ্য দেখানো যাচ্ছে না। নিচের তালিকা ও তথ্য দেখুন।"
          : "3D preview unavailable in this browser/session. Metadata and source links remain below."}
      </p>
    </div>
  );

  return (
    <div ref={containerRef} className="relative h-[360px] w-full overflow-hidden rounded-2xl border border-white/15 bg-[#05080f] sm:h-[440px]">
      {!webgl ? (
        fallbackView
      ) : (
        <ModelErrorBoundary resetKey={`${url}-${resetNonce}`} fallback={fallbackView}>
          <Canvas
            key={resetNonce}
            shadows
            dpr={[1, 2]}
            frameloop={inView ? "always" : "never"}
            camera={{ position: [2.8, 1.8, 3.2], fov: 40, near: 0.05, far: 50 }}
            aria-label={title}
          >
            <color attach="background" args={["#05080f"]} />
            <hemisphereLight args={["#dbeafe", "#090f1f", 0.7]} />
            <directionalLight position={[4, 6, 4]} intensity={2.4} color="#fff4e0" castShadow />
            <directionalLight position={[-4, 2, -3]} intensity={1.3} color="#7fb0ff" />
            <directionalLight position={[0, -3, 3]} intensity={0.4} color="#f2a64a" />
            <Suspense fallback={null}>
              <FramedGlb url={url} />
            </Suspense>
            <OrbitControls
              makeDefault
              enablePan={false}
              minDistance={1.5}
              maxDistance={7}
              autoRotate={autoRotate && !reducedMotion && inView}
              autoRotateSpeed={1.1}
            />
          </Canvas>
          <Suspense fallback={<LoadingOverlay lang={lang} />}>
            <span className="sr-only">{title}</span>
          </Suspense>
        </ModelErrorBoundary>
      )}

      <div className="absolute right-3 bottom-3 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setAutoRotate((v) => !v)}
          aria-pressed={autoRotate}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/15 bg-[#070d1c]/85 px-3 text-xs text-[#f4f7ff] backdrop-blur hover:bg-white/10"
        >
          <LuRotateCw className="h-3.5 w-3.5" />
          {lang === "bn" ? (autoRotate ? "ঘূর্ণন চালু" : "ঘূর্ণন বন্ধ") : autoRotate ? "Auto-rotate on" : "Auto-rotate off"}
        </button>
        <button
          type="button"
          onClick={() => setResetNonce((n) => n + 1)}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/15 bg-[#070d1c]/85 px-3 text-xs text-[#f4f7ff] backdrop-blur hover:bg-white/10"
          aria-label={lang === "bn" ? "দৃশ্য রিসেট" : "Reset camera"}
        >
          <LuRefreshCw className="h-3.5 w-3.5" />
          {lang === "bn" ? "রিসেট" : "Reset"}
        </button>
      </div>
    </div>
  );
}
