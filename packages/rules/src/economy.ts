import { BALANCE, RESOURCE_IDS, type ResourceId } from "./balance.ts";
import {
  availableWorkers,
  buildingDefinition,
  capFor,
  emptyResources,
  storageCapacity,
  totalResidents,
  workingBuildings,
  type HouseState,
} from "./house.ts";

const EPSILON = 1e-6;
const MAX_SEGMENTS = 1000;

export interface BuildingFlow {
  buildingId: string;
  /** Share of required workers the building has, 0..1. */
  staffing: number;
  /** Share of full output it actually reaches, 0..1 (staffing times input supply). */
  efficiency: number;
}

export interface Flows {
  buildings: BuildingFlow[];
  /** Net change per hour for each resource. */
  rates: Record<ResourceId, number>;
  /** Production per hour after tax. */
  production: Record<ResourceId, number>;
  consumption: Record<ResourceId, number>;
  /** Tax per hour handed to the city's treasury. */
  tax: Record<ResourceId, number>;
  residents: number;
  workers: number;
  /** Share of residents' bread demand that is covered, 0..1. */
  fed: number;
}

/**
 * Instantaneous flows for the given stock. A consumer of an empty resource runs only as fast
 * as that resource is produced; consumers share the shortfall proportionally.
 */
export function computeFlows(house: HouseState, amounts: Record<ResourceId, number>): Flows {
  const working = workingBuildings(house);

  let freeWorkers = availableWorkers(house);
  const staffing = new Map<string, number>();
  for (const b of working) {
    const required = buildingDefinition(b.type).workers * b.level;
    if (required === 0) {
      staffing.set(b.id, 1);
      continue;
    }
    const assigned = Math.min(required, freeWorkers);
    freeWorkers -= assigned;
    staffing.set(b.id, assigned / required);
  }

  const residents = totalResidents(house);
  const breadDemand = residents * BALANCE.economy.breadPerResidentPerHour;

  // supply[r]: share of demand for r that can be served (1 unless r is empty and underproduced).
  const supply = new Map<ResourceId, number>(RESOURCE_IDS.map((r) => [r, 1]));
  const efficiencyOf = (id: string, inputs: readonly ResourceId[]) => {
    let eff = staffing.get(id) ?? 0;
    for (const r of inputs) eff = Math.min(eff, (staffing.get(id) ?? 0) * (supply.get(r) ?? 1));
    return eff;
  };

  // The tax takes its share of every output before the house can use it.
  const kept = 1 - house.taxRate;

  // Production chains are short and acyclic, so a few passes settle the supply shares.
  for (let pass = 0; pass < RESOURCE_IDS.length + 1; pass++) {
    const production = emptyResources();
    const demand = emptyResources();
    for (const b of working) {
      const def = buildingDefinition(b.type);
      const inputs = Object.keys(def.inputs) as ResourceId[];
      const eff = efficiencyOf(b.id, inputs);
      const full = staffing.get(b.id) ?? 0;
      for (const [r, amount] of Object.entries(def.outputs) as [ResourceId, number][]) {
        production[r] += amount * b.level * eff * kept;
      }
      for (const [r, amount] of Object.entries(def.inputs) as [ResourceId, number][]) {
        demand[r] += amount * b.level * full;
      }
    }
    demand.bread += breadDemand;

    let changed = false;
    for (const r of RESOURCE_IDS) {
      const next = amounts[r] > EPSILON || demand[r] <= production[r] + EPSILON ? 1 : production[r] / demand[r];
      if (Math.abs(next - (supply.get(r) ?? 1)) > EPSILON) {
        supply.set(r, next);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const production = emptyResources();
  const consumption = emptyResources();
  const tax = emptyResources();
  const buildings: BuildingFlow[] = [];
  for (const b of working) {
    const def = buildingDefinition(b.type);
    const inputs = Object.keys(def.inputs) as ResourceId[];
    const eff = efficiencyOf(b.id, inputs);
    buildings.push({ buildingId: b.id, staffing: staffing.get(b.id) ?? 0, efficiency: eff });
    for (const [r, amount] of Object.entries(def.outputs) as [ResourceId, number][]) {
      production[r] += amount * b.level * eff * kept;
      tax[r] += amount * b.level * eff * house.taxRate;
    }
    for (const [r, amount] of Object.entries(def.inputs) as [ResourceId, number][]) {
      consumption[r] += amount * b.level * eff;
    }
  }
  const fed = supply.get("bread") ?? 1;
  consumption.bread += breadDemand * fed;

  const rates = emptyResources();
  for (const r of RESOURCE_IDS) {
    const net = production[r] - consumption[r] + (house.income?.[r] ?? 0);
    rates[r] = Math.abs(net) < EPSILON ? 0 : net;
  }

  return {
    buildings,
    rates,
    production,
    consumption,
    tax,
    residents,
    workers: availableWorkers(house),
    fed: residents === 0 ? 1 : fed,
  };
}

/**
 * Advances the house's resources from `settledAt` to `now` (architecture rule 3).
 * The time is split at every moment a resource runs out, because flows change there.
 */
export function settle(house: HouseState, now: number): HouseState {
  if (now <= house.settledAt) return house;

  const capacity = storageCapacity(house);
  const amounts = { ...house.resources };
  const taxOwed = { ...house.taxOwed };
  let produced = house.produced;
  let t = house.settledAt;

  for (let segment = 0; segment < MAX_SEGMENTS && t < now; segment++) {
    const { rates, tax, production } = computeFlows(house, amounts);
    const dtHours = Math.min((now - t) / BALANCE.time.HOUR_MS, hoursUntilShortage(amounts, rates));
    for (const r of RESOURCE_IDS) {
      const next = amounts[r] + rates[r] * dtHours;
      amounts[r] = Math.min(capFor(r, capacity), next < EPSILON ? 0 : next);
      taxOwed[r] += tax[r] * dtHours;
      produced += (production[r] + tax[r]) * dtHours;
    }
    t = Math.min(now, t + dtHours * BALANCE.time.HOUR_MS);
  }

  return { ...house, resources: amounts, taxOwed, produced, settledAt: now };
}

function hoursUntilShortage(amounts: Record<ResourceId, number>, rates: Record<ResourceId, number>): number {
  let hours = Number.POSITIVE_INFINITY;
  for (const r of RESOURCE_IDS) {
    if (rates[r] < 0 && amounts[r] > EPSILON) hours = Math.min(hours, amounts[r] / -rates[r]);
  }
  return hours;
}

/**
 * When the flows of a settled house change next because a resource runs out, or null if they never do
 * on their own. Clients use it to know when a displayed rate stops being valid.
 */
export function nextFlowChange(house: HouseState): number | null {
  const { rates } = computeFlows(house, house.resources);
  const hours = hoursUntilShortage(house.resources, rates);
  return Number.isFinite(hours) ? house.settledAt + Math.ceil(hours * BALANCE.time.HOUR_MS) : null;
}
