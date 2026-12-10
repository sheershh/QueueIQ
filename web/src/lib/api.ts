// The browser's only way to the model: GET /api/v1/... on this site's own origin.
// Every project has exactly one URL (fixed parameter order, no defaults spelled out), so repeat
// questions are answered by the CDN cache instead of the function (decisions D-063, D-064).
import type { Project } from "./types";

export function projectQuery(p: Project): string {
  const q = new URLSearchParams();
  q.set("iso", p.iso);
  q.set("state", p.state);
  if (p.county) q.set("county", p.county);
  q.set("fuel", p.fuel);
  q.set("capacity_mw", String(p.capacity_mw));
  if (p.storage && p.fuel !== "battery") q.set("storage", "true");
  return q.toString();
}

export class ApiError extends Error {
  constructor(public problems: string[]) {
    super(problems.join(" "));
  }
}

const cache = new Map<string, Promise<unknown>>();

async function load(path: string, signal?: AbortSignal): Promise<unknown> {
  const r = await fetch(path, { signal });
  if (r.ok) return r.json();
  let problems = [`The model service answered ${r.status}. Try again in a moment.`];
  if (r.status === 422) {
    const body = await r.json().catch(() => null);
    const detail = body?.detail;
    if (Array.isArray(detail)) {
      problems = detail.map((d: unknown) => (typeof d === "string" ? d : String((d as { msg?: string }).msg)));
    }
  }
  throw new ApiError(problems);
}

/** Fetch once per URL per page view; failed requests are forgotten so they can be retried. */
export function getJSON<T>(path: string): Promise<T> {
  let p = cache.get(path);
  if (!p) {
    p = load(path).catch((e) => {
      cache.delete(path);
      throw e;
    });
    cache.set(path, p);
  }
  return p as Promise<T>;
}
