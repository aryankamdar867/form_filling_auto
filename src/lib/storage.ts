"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { HistoryEntry, Profile } from "./types";
import { EMPTY_PROFILE } from "./types";

const listeners = new Map<string, Set<() => void>>();
const cache = new Map<string, { raw: string | null; value: unknown }>();

function emit(key: string) {
  listeners.get(key)?.forEach((l) => l());
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key) emit(e.key);
  });
}

function read<T>(key: string, fallback: T, revive?: (v: unknown) => T): T {
  const raw = window.localStorage.getItem(key);
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.value as T;
  let value: T = fallback;
  if (raw !== null) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      value = revive ? revive(parsed) : (parsed as T);
    } catch {
      value = fallback;
    }
  }
  cache.set(key, { raw, value });
  return value;
}

/** localStorage-backed state that is SSR-safe and syncs across components and tabs. */
export function useLocalStorage<T>(key: string, fallback: T, revive?: (v: unknown) => T) {
  const subscribe = useCallback(
    (cb: () => void) => {
      if (!listeners.has(key)) listeners.set(key, new Set());
      listeners.get(key)!.add(cb);
      return () => listeners.get(key)?.delete(cb);
    },
    [key],
  );
  const value = useSyncExternalStore(
    subscribe,
    () => read(key, fallback, revive),
    () => fallback,
  );
  const setValue = useCallback(
    (next: T | ((prev: T) => T)) => {
      const prev = read(key, fallback, revive);
      const resolved = typeof next === "function" ? (next as (p: T) => T)(prev) : next;
      window.localStorage.setItem(key, JSON.stringify(resolved));
      emit(key);
    },
    [key, fallback, revive],
  );
  return [value, setValue] as const;
}

/** Merge stored data over defaults so older saved profiles gain new fields. */
function reviveProfile(v: unknown): Profile {
  const p = (v && typeof v === "object" ? v : {}) as Partial<Profile>;
  return {
    ...EMPTY_PROFILE,
    ...p,
    customRules: Array.isArray(p.customRules) ? p.customRules : [],
    fallback: { ...EMPTY_PROFILE.fallback, ...(p.fallback ?? {}) },
  };
}

const EMPTY_HISTORY: HistoryEntry[] = [];
const reviveHistory = (v: unknown): HistoryEntry[] => (Array.isArray(v) ? (v as HistoryEntry[]) : EMPTY_HISTORY);

export const PROFILE_KEY = "formfill.profile.v1";
export const HISTORY_KEY = "formfill.history.v1";
export const MAX_HISTORY = 25;

export function useProfile() {
  return useLocalStorage<Profile>(PROFILE_KEY, EMPTY_PROFILE, reviveProfile);
}

export function useHistory() {
  return useLocalStorage<HistoryEntry[]>(HISTORY_KEY, EMPTY_HISTORY, reviveHistory);
}
