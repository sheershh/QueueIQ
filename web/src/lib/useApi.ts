"use client";

import { useEffect, useState } from "react";
import { ApiError, getJSON } from "./api";

export interface ApiState<T> {
  /** The latest answer received, kept while a newer request loads (so results don't flicker). */
  data?: T;
  /** Problems with the current request (input errors from the API, or a network failure). */
  error?: string[];
  loading: boolean;
}

export function useApi<T>(path: string | null): ApiState<T> {
  const [got, setGot] = useState<{ path: string; data?: T; error?: string[] } | null>(null);
  useEffect(() => {
    if (!path) return;
    let live = true;
    getJSON<T>(path).then(
      (data) => live && setGot({ path, data }),
      (e) =>
        live &&
        setGot({
          path,
          error:
            e instanceof ApiError
              ? e.problems
              : ["Could not reach the model service. Check your connection and try again."],
        }),
    );
    return () => {
      live = false;
    };
  }, [path]);
  const current = got?.path === path;
  return {
    data: got?.data,
    error: current ? got?.error : undefined,
    loading: path !== null && !current,
  };
}

/** `value`, updated only after it has stopped changing for `ms` milliseconds. */
export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
