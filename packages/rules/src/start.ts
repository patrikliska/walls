import { BALANCE } from "./balance.ts";
import { emptyResources, withResources, type BuildingState, type HouseState } from "./house.ts";

/**
 * The state a new house starts in. Starting buildings are placed, already finished,
 * on the given city plots in order; `ids` supplies one building id per starting building.
 */
export function startingHouseState(
  now: number,
  cityPlotIds: readonly string[],
  ids: readonly string[],
  taxRate: number,
): HouseState {
  const buildings: BuildingState[] = BALANCE.house.startingBuildings.map((type, index) => {
    const plotId = cityPlotIds[index];
    const id = ids[index];
    if (plotId === undefined || id === undefined) throw new Error("Not enough plots or ids for starting buildings");
    return { id, type, plotId, level: 1, status: "active", completesAt: null, order: index };
  });
  return {
    resources: withResources(BALANCE.house.startingResources),
    settledAt: now,
    retinue: BALANCE.house.startingRetinue,
    away: 0,
    buildings,
    taxRate,
    taxOwed: emptyResources(),
    produced: 0,
  };
}
