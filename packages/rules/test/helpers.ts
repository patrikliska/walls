import type { BuildingState, BuildingType, HouseState, ResourceAmounts } from "../src/index.ts";
import { emptyResources, withResources } from "../src/index.ts";

export const HOUR = 3_600_000;

let counter = 0;

export function building(type: BuildingType, level = 1, extra: Partial<BuildingState> = {}): BuildingState {
  counter += 1;
  return {
    id: `b${counter}`,
    type,
    plotId: `p${counter}`,
    level,
    status: "active",
    completesAt: null,
    order: counter,
    ...extra,
  };
}

export function house(buildings: BuildingState[], resources: ResourceAmounts = {}, retinue = 0, taxRate = 0): HouseState {
  return { resources: withResources(resources), settledAt: 0, retinue, away: 0, buildings, taxRate, taxOwed: emptyResources(), produced: 0 };
}
