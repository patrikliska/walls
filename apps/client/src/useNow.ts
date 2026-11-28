import { BALANCE, RESOURCE_IDS, type ResourceId } from "@hradby/rules";
import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import { serverOffsetAtom } from "./state.ts";

/** Local time, refreshed every `intervalMs`. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** Estimated server time, refreshed every `intervalMs`. */
export function useServerNow(intervalMs = 1000): number {
  return useNow(intervalMs) + useAtomValue(serverOffsetAtom);
}

/**
 * Amounts moved forward from `asOf` with the server's rates, for display between updates.
 * The server's rates stay valid until `validUntil`, when the client fetches fresh numbers anyway.
 */
export function project(
  amounts: Record<ResourceId, number>,
  rates: Record<ResourceId, number>,
  asOf: number,
  now: number,
  cap: (r: ResourceId) => number = () => Number.POSITIVE_INFINITY,
  validUntil: number | null = null,
): Record<ResourceId, number> {
  const until = validUntil === null ? now : Math.min(now, validUntil);
  // Rates are per game hour.
  const hours = Math.max(0, until - asOf) / BALANCE.time.HOUR_MS;
  const result = {} as Record<ResourceId, number>;
  for (const r of RESOURCE_IDS) {
    const value = amounts[r] + rates[r] * hours;
    // Never cut an amount that already exceeds the cap; only stop it from growing past it.
    result[r] = Math.min(Math.max(cap(r), amounts[r]), Math.max(0, value));
  }
  return result;
}
