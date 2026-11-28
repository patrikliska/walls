import { BALANCE, RESOURCE_IDS, type BuildingType, type ResourceAmounts, type ResourceId } from "./balance.ts";
import { settle } from "./economy.ts";
import { buildingDefinition, type BuildingState, type HouseState, type PlotInfo, type RuleResult } from "./house.ts";

/** Cost of building a level (1 = new building). */
export function levelCost(type: BuildingType, level: number): Record<ResourceId, number> {
  const base: ResourceAmounts = buildingDefinition(type).cost;
  const factor = BALANCE.levels.costGrowth ** (level - 1);
  const cost = {} as Record<ResourceId, number>;
  for (const r of RESOURCE_IDS) cost[r] = Math.ceil((base[r] ?? 0) * factor);
  return cost;
}

export function levelBuildTime(type: BuildingType, level: number): number {
  return Math.round(buildingDefinition(type).buildTimeMs * BALANCE.levels.timeGrowth ** (level - 1));
}

function canAfford(house: HouseState, cost: Record<ResourceId, number>): boolean {
  return RESOURCE_IDS.every((r) => house.resources[r] + 1e-6 >= cost[r]);
}

function pay(house: HouseState, cost: Record<ResourceId, number>): HouseState {
  const resources = { ...house.resources };
  for (const r of RESOURCE_IDS) resources[r] = Math.max(0, resources[r] - cost[r]);
  return { ...house, resources };
}

function busyCount(house: HouseState): number {
  return house.buildings.filter((b) => b.status !== "active").length;
}

export interface ConstructionStarted {
  house: HouseState;
  building: BuildingState;
}

export function startConstruction(
  house: HouseState,
  input: { plot: PlotInfo; type: BuildingType; buildingId: string },
  now: number,
): RuleResult<ConstructionStarted> {
  const { plot, type, buildingId } = input;
  if (!plot.ownedByHouse) return { ok: false, error: "plot_not_owned" };
  if (house.buildings.some((b) => b.plotId === plot.id)) return { ok: false, error: "plot_occupied" };
  if (buildingDefinition(type).plotKind !== plot.kind) return { ok: false, error: "wrong_plot_kind" };
  if (busyCount(house) >= BALANCE.house.constructionSlots) return { ok: false, error: "no_construction_slot" };

  const settled = settle(house, now);
  const cost = levelCost(type, 1);
  if (!canAfford(settled, cost)) return { ok: false, error: "not_enough_resources" };

  const building: BuildingState = {
    id: buildingId,
    type,
    plotId: plot.id,
    level: 0,
    status: "constructing",
    completesAt: now + levelBuildTime(type, 1),
    order: Math.max(0, ...house.buildings.map((b) => b.order + 1)),
  };
  const paid = pay(settled, cost);
  return { ok: true, value: { house: { ...paid, buildings: [...paid.buildings, building] }, building } };
}

export function startUpgrade(house: HouseState, buildingId: string, now: number): RuleResult<ConstructionStarted> {
  const target = house.buildings.find((b) => b.id === buildingId);
  if (!target) return { ok: false, error: "building_not_found" };
  if (target.status !== "active") return { ok: false, error: "building_busy" };
  if (target.level >= BALANCE.levels.max) return { ok: false, error: "max_level" };
  if (busyCount(house) >= BALANCE.house.constructionSlots) return { ok: false, error: "no_construction_slot" };

  const settled = settle(house, now);
  const nextLevel = target.level + 1;
  const cost = levelCost(target.type, nextLevel);
  if (!canAfford(settled, cost)) return { ok: false, error: "not_enough_resources" };

  const building: BuildingState = {
    ...target,
    status: "upgrading",
    completesAt: now + levelBuildTime(target.type, nextLevel),
  };
  const paid = pay(settled, cost);
  return {
    ok: true,
    value: { house: { ...paid, buildings: paid.buildings.map((b) => (b.id === buildingId ? building : b)) }, building },
  };
}

/** Finishes a construction or upgrade at time `at`; resources are settled up to that moment first. */
export function completeConstruction(house: HouseState, buildingId: string, at: number): RuleResult<HouseState> {
  const target = house.buildings.find((b) => b.id === buildingId);
  if (!target) return { ok: false, error: "building_not_found" };
  if (target.status === "active") return { ok: true, value: house };

  const settled = settle(house, Math.max(at, house.settledAt));
  const done: BuildingState = { ...target, level: target.level + 1, status: "active", completesAt: null };
  return { ok: true, value: { ...settled, buildings: settled.buildings.map((b) => (b.id === buildingId ? done : b)) } };
}
