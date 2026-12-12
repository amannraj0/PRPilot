import { useEffect, useState } from "react";
import type { EvalSummary, Review } from "./types";

export async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(path, { headers: { accept: "application/json" } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `${r.status} ${r.statusText}`);
  return body as T;
}

const cache = new Map<string, Promise<unknown>>();

export function load<T>(path: string, fresh = false): Promise<T> {
  if (fresh || !cache.has(path)) cache.set(path, getJson<T>(path).catch((e) => { cache.delete(path); throw e; }));
  return cache.get(path) as Promise<T>;
}

export function useApi<T>(path: string | null, deps: unknown[] = []) {
  const [state, set] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: !!path });
  useEffect(() => {
    if (!path) return;
    let live = true;
    set((s) => ({ ...s, loading: true }));
    load<T>(path).then((data) => live && set({ data, loading: false }), (e: Error) => live && set({ error: e.message, loading: false }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  return state;
}

export const useEval = () => useApi<EvalSummary>("/api/eval");
export const useReviews = () => useApi<{ live: Review[]; demo: Review[] }>("/api/reviews");
export const useReview = (id: string) => useApi<Review>(`/api/reviews/${id}`, [id]);

export interface Health { ok: boolean; database: boolean | string; appConfigured: boolean; llm: string | null; worker: string | null }
export interface AppInfo { configured: boolean; slug: string | null; installUrl: string | null; owner: string | null }
