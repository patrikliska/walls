import {
  BALANCE,
  RESOURCE_IDS,
  type BuildingDefinition,
  type BuildingType,
  type PlotKind,
  type ResourceAmounts,
  type ResourceId,
} from "./balance.ts";

export type BuildingStatus = "constructing" | "upgrading" | "active";

export interface BuildingState {
  id: string;
  type: BuildingType;
  plotId: string;
  /** Current working level; 0 while the first construction runs. */
  level: number;
  status: BuildingStatus;
  /** When the running construction or upgrade finishes, otherwise null. */
  completesAt: number | null;
  /** Order in which buildings get workers. Lower goes first. */
  order: number;
}

export interface HouseState {
  resources: Record<ResourceId, number>;
  /** Time the resources were last computed. */
  settledAt: number;
  /** Men of the retinue at home. */
  retinue: number;
  /** Men of the retinue away on a campaign; they do not work either. */
  away: number;
  buildings: BuildingState[];
  /** The city's tax rate on production, 0..1. */
  taxRate: number;
  /** Tax accrued since it was last handed to the treasury. */
  taxOwed: Record<ResourceId, number>;
  /** Units the house produced this season, tax included; its production score in the season ranking. */
  produced: number;
  /**
   * Income per game hour from outside its buildings (dividends of NPC shares), untaxed and not counted as
   * production. Derived from what the house holds when it is loaded, never stored.
   */
  income?: Partial<Record<ResourceId, number>>;
}

export interface PlotInfo {
  id: string;
  kind: PlotKind;
  ownedByHouse: boolean;
}

export type RuleError =
  | "plot_not_owned"
  | "plot_occupied"
  | "wrong_plot_kind"
  | "not_enough_resources"
  | "no_construction_slot"
  | "building_not_found"
  | "building_busy"
  | "max_level"
  | "not_tradable"
  | "invalid_price"
  | "invalid_quantity"
  | "too_many_orders"
  | "order_not_found"
  | "not_enough_residents"
  | "not_enough_men"
  | "campaign_closed";

export type RuleResult<T> = { ok: true; value: T } | { ok: false; error: RuleError };

export function buildingDefinition(type: BuildingType): BuildingDefinition {
  return BALANCE.buildings[type];
}

export function emptyResources(): Record<ResourceId, number> {
  const result = {} as Record<ResourceId, number>;
  for (const id of RESOURCE_IDS) result[id] = 0;
  return result;
}

export function withResources(amounts: ResourceAmounts): Record<ResourceId, number> {
  const result = emptyResources();
  for (const id of RESOURCE_IDS) result[id] = amounts[id] ?? 0;
  return result;
}

/** Buildings that currently work (a building being upgraded keeps working at its old level). */
export function workingBuildings(house: HouseState): BuildingState[] {
  return house.buildings
    .filter((b) => b.level > 0)
    .toSorted((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

export function totalResidents(house: HouseState): number {
  let residents = 0;
  for (const b of workingBuildings(house)) residents += buildingDefinition(b.type).residents * b.level;
  return residents;
}

/** Residents not serving in the retinue, at home or away. */
export function availableWorkers(house: HouseState): number {
  return Math.max(0, totalResidents(house) - house.retinue - house.away);
}

export function storageCapacity(house: HouseState): number {
  let capacity = BALANCE.economy.baseStorage;
  for (const b of workingBuildings(house)) capacity += buildingDefinition(b.type).storage * b.level;
  return capacity;
}

/** Adds goods to a house; whatever does not fit into storage is lost. */
export function credit(house: HouseState, amounts: ResourceAmounts): HouseState {
  const capacity = storageCapacity(house);
  const resources = { ...house.resources };
  for (const [r, amount] of Object.entries(amounts) as [ResourceId, number][]) {
    resources[r] = Math.max(resources[r], Math.min(capFor(r, capacity), resources[r] + amount));
  }
  return { ...house, resources };
}

/** Removes goods from a house; the caller must have checked they are there. */
export function debit(house: HouseState, amounts: ResourceAmounts): HouseState {
  const resources = { ...house.resources };
  for (const [r, amount] of Object.entries(amounts) as [ResourceId, number][]) {
    resources[r] = Math.max(0, resources[r] - amount);
  }
  return { ...house, resources };
}

export function has(house: HouseState, amounts: ResourceAmounts): boolean {
  return (Object.entries(amounts) as [ResourceId, number][]).every(([r, amount]) => house.resources[r] + 1e-6 >= amount);
}

export function capFor(resource: ResourceId, capacity: number): number {
  return (BALANCE.economy.uncappedResources as readonly ResourceId[]).includes(resource)
    ? Number.POSITIVE_INFINITY
    : capacity;
}
