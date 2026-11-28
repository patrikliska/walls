import type { BuildingType } from "@hradby/rules";
import { useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useState } from "react";
import { api, ApiRequestError } from "./api.ts";
import { actionErrorAtom, cityAtom, houseAtom, receiveHouseAtom } from "./state.ts";

/** How often the client refreshes while nothing else triggers it. Live push arrives in M2. */
const POLL_MS = 5000;

export type LoadState = "loading" | "ready" | "failed";

export function useGameData(): { state: LoadState; reload: () => void } {
  const setCity = useSetAtom(cityAtom);
  const setHouse = useSetAtom(receiveHouseAtom);
  const house = useAtomValue(houseAtom);
  const [state, setState] = useState<LoadState>("loading");
  const [attempt, setAttempt] = useState(0);

  const refresh = useCallback(async () => {
    const [city, house] = await Promise.all([api.city(), api.house()]);
    setCity(city);
    setHouse(house);
  }, [setCity, setHouse]);

  useEffect(() => {
    let cancelled = false;
    refresh().then(
      () => !cancelled && setState("ready"),
      () => !cancelled && setState("failed"),
    );
    const timer = setInterval(() => void refresh().catch(() => {}), POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [refresh, attempt]);

  // Refresh right when the next construction finishes.
  const nextCompletion = house?.buildings.reduce<number | null>(
    (soonest, b) => (b.completesAt !== null && (soonest === null || b.completesAt < soonest) ? b.completesAt : soonest),
    null,
  );
  useEffect(() => {
    if (nextCompletion == null || house == null) return;
    const delay = Math.max(0, nextCompletion - house.asOf) + 250;
    const timer = setTimeout(() => void refresh().catch(() => {}), delay);
    return () => clearTimeout(timer);
  }, [nextCompletion, house, refresh]);

  const reload = useCallback(() => {
    setState("loading");
    setAttempt((n) => n + 1);
  }, []);

  return { state, reload };
}

export function useActions() {
  const setCity = useSetAtom(cityAtom);
  const setHouse = useSetAtom(receiveHouseAtom);
  const setError = useSetAtom(actionErrorAtom);
  const [pending, setPending] = useState(false);

  const run = useCallback(
    async (action: () => ReturnType<typeof api.house>) => {
      setPending(true);
      setError(null);
      try {
        setHouse(await action());
        setCity(await api.city());
      } catch (error) {
        setError(error instanceof ApiRequestError ? `error.${error.code}` : "error.network");
      } finally {
        setPending(false);
      }
    },
    [setCity, setHouse, setError],
  );

  return {
    pending,
    build: (plotId: string, type: BuildingType) => run(() => api.build({ plotId, type })),
    upgrade: (buildingId: string) => run(() => api.upgrade(buildingId)),
  };
}
