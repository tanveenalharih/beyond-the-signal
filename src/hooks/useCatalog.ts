import { useCallback, useEffect, useState } from "react";
import { catalog } from "../data/catalog";
import { fetchApiArtifacts, fetchApiTimeline, getApiBaseUrl, type DataSourceMode } from "../lib/apiClient";
import type { Artifact, ObjectStatus, ObjectType, PlanetId, Precision, TimelineEvent } from "../types/catalog";

export type UseCatalogState = {
  objects: Artifact[];
  events: TimelineEvent[];
  total: number;
  loading: boolean;
  error: string | null;
  source: DataSourceMode;
  retry: () => void;
};

export function useCatalog(params: {
  planet?: PlanetId;
  type?: ObjectType;
  status?: ObjectStatus;
  precision?: Precision;
  q?: string;
  page?: number;
  limit?: number;
} = {}): UseCatalogState {
  const apiConfigured = Boolean(getApiBaseUrl());
  const [objects, setObjects] = useState<Artifact[]>(() => catalog.objects);
  const [events, setEvents] = useState<TimelineEvent[]>(() => catalog.events);
  const [total, setTotal] = useState<number>(() => catalog.objects.length);
  const [loading, setLoading] = useState<boolean>(apiConfigured);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<DataSourceMode>("local");
  const [nonce, setNonce] = useState(0);

  const retry = useCallback(() => {
    setNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!apiConfigured) {
      setObjects(catalog.objects);
      setEvents(catalog.events);
      setTotal(catalog.objects.length);
      setLoading(false);
      setError(null);
      setSource("local");
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    Promise.all([
      fetchApiArtifacts({
        planet: params.planet,
        type: params.type,
        status: params.status,
        precision: params.precision,
        q: params.q,
        page: params.page ?? 1,
        limit: params.limit ?? 100,
        signal: controller.signal,
      }),
      fetchApiTimeline(params.planet, controller.signal),
    ])
      .then(([artifactRes, timelineRes]) => {
        if (controller.signal.aborted) return;
        setObjects(artifactRes.items);
        setTotal(artifactRes.total);
        setEvents(timelineRes);
        setSource("live");
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        // Offline / API failure: fall back to bundled local catalog so UX never breaks.
        setObjects(catalog.objects);
        setEvents(catalog.events);
        setTotal(catalog.objects.length);
        setSource("local");
        setError(err instanceof Error ? err.message : "Failed to reach live catalog");
        setLoading(false);
      });

    return () => controller.abort();
  }, [apiConfigured, params.planet, params.type, params.status, params.precision, params.q, params.page, params.limit, nonce]);

  return { objects, events, total, loading, error, source, retry };
}
