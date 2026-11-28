import { BALANCE, type ResourceId } from "@hradby/rules";
import type { HouseView } from "@hradby/shared";
import { project, useServerNow } from "../useNow.ts";

const UNCAPPED = BALANCE.economy.uncappedResources as readonly ResourceId[];

/** The house's amounts moved forward to now with the server's rates, for display only. */
export function useHouseAmounts(house: HouseView): Record<ResourceId, number> {
  const now = useServerNow();
  return project(
    house.resources,
    house.rates,
    house.asOf,
    now,
    (r) => (UNCAPPED.includes(r) ? Number.POSITIVE_INFINITY : house.capacity),
    house.nextChangeAt,
  );
}
