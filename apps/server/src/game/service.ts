import { randomUUID } from "node:crypto";
import {
  completeConstruction,
  computeFlows,
  generateCityLayout,
  settle,
  startConstruction,
  startUpgrade,
  storageCapacity,
  totalResidents,
  type BuildingType,
  type DistrictIndex,
  type HouseState,
  type RuleError,
  type RuleResult,
} from "@hradby/rules";
import type { BuildingView, CityView, HouseView } from "@hradby/shared";
import { eq } from "drizzle-orm";
import type { Clock } from "../clock.ts";
import type { Db, Tx } from "../db/client.ts";
import { buildings, cities, houses, plots } from "../db/schema.ts";
import { scheduleEvent, type EventHandlers, type EventRow } from "../events/queue.ts";
import { loadHouse, saveHouse, toBuildingState, type HouseRow } from "./repository.ts";

export const CONSTRUCTION_COMPLETE = "construction_complete";

interface ConstructionPayload {
  houseId: string;
  buildingId: string;
}

export const gameEventHandlers: EventHandlers = {
  [CONSTRUCTION_COMPLETE]: async (tx: Tx, event: EventRow) => {
    const { houseId, buildingId } = event.payload as unknown as ConstructionPayload;
    const loaded = await loadHouse(tx, houseId, true);
    if (!loaded) throw new Error(`House ${houseId} not found`);
    const result = completeConstruction(loaded.state, buildingId, event.dueAt.getTime());
    if (!result.ok) throw new Error(result.error);
    await saveHouse(tx, loaded.row, result.value);
  },
};

function buildingViews(row: HouseRow, state: HouseState): BuildingView[] {
  return state.buildings.map((b) => ({
    id: b.id,
    plotId: b.plotId,
    ownerHouseId: row.id,
    type: b.type,
    level: b.level,
    status: b.status,
    completesAt: b.completesAt,
  }));
}

export function toHouseView(row: HouseRow, state: HouseState, now: number): HouseView {
  const settled = settle(state, now);
  const flows = computeFlows(settled, settled.resources);
  return {
    id: row.id,
    name: row.name,
    cityId: row.cityId,
    district: row.district as DistrictIndex,
    asOf: settled.settledAt,
    resources: settled.resources,
    rates: flows.rates,
    capacity: storageCapacity(settled),
    residents: totalResidents(settled),
    workers: flows.workers,
    retinue: settled.retinue,
    fed: flows.fed,
    buildings: buildingViews(row, settled),
    flows: flows.buildings,
  };
}

export type ServiceResult<T> = { ok: true; value: T } | { ok: false; error: RuleError | "not_found" };

export class GameService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    /** Called after an event was scheduled so the scheduler can wake up in time. */
    private readonly onScheduled: (dueAt: number) => void = () => {},
  ) {}

  async getHouse(houseId: string): Promise<HouseView | null> {
    const loaded = await loadHouse(this.db, houseId);
    return loaded ? toHouseView(loaded.row, loaded.state, this.clock.now()) : null;
  }

  async getCity(cityId: string): Promise<CityView | null> {
    const [city] = await this.db.select().from(cities).where(eq(cities.id, cityId));
    if (!city) return null;
    const [plotRows, buildingRows, houseRows] = await Promise.all([
      this.db.select().from(plots).where(eq(plots.cityId, cityId)),
      this.db.select().from(buildings).where(eq(buildings.cityId, cityId)),
      this.db.select({ id: houses.id, name: houses.name }).from(houses).where(eq(houses.cityId, cityId)),
    ]);
    return {
      id: city.id,
      name: city.name,
      state: "peace",
      layout: generateCityLayout(),
      plots: plotRows.map((p) => ({
        id: p.id,
        x: p.x,
        y: p.y,
        kind: p.kind,
        district: p.district as DistrictIndex,
        ownerHouseId: p.ownerHouseId,
      })),
      buildings: buildingRows.map((row) => {
        const { order: _order, ...building } = toBuildingState(row);
        return { ...building, ownerHouseId: row.houseId };
      }),
      houses: houseRows,
    };
  }

  build(houseId: string, plotId: string, type: BuildingType): Promise<ServiceResult<HouseView>> {
    return this.act(houseId, async (tx, state, now) => {
      const [plot] = await tx.select().from(plots).where(eq(plots.id, plotId));
      if (!plot) return { ok: false, error: "not_found" };
      return startConstruction(
        state,
        { plot: { id: plot.id, kind: plot.kind, ownedByHouse: plot.ownerHouseId === houseId }, type, buildingId: randomUUID() },
        now,
      );
    });
  }

  upgrade(houseId: string, buildingId: string): Promise<ServiceResult<HouseView>> {
    return this.act(houseId, async (_tx, state, now) => startUpgrade(state, buildingId, now));
  }

  /** Runs a construction-starting action under a lock on the house and schedules its completion. */
  private async act(
    houseId: string,
    action: (
      tx: Tx,
      state: HouseState,
      now: number,
    ) => Promise<RuleResult<{ house: HouseState; building: { id: string; completesAt: number | null } }> | { ok: false; error: "not_found" }>,
  ): Promise<ServiceResult<HouseView>> {
    const now = this.clock.now();
    const result = await this.db.transaction(async (tx): Promise<ServiceResult<HouseView>> => {
      const loaded = await loadHouse(tx, houseId, true);
      if (!loaded) return { ok: false, error: "not_found" };
      const outcome = await action(tx, loaded.state, now);
      if (!outcome.ok) return outcome;

      const { house, building } = outcome.value;
      await saveHouse(tx, loaded.row, house);
      if (building.completesAt !== null) {
        await scheduleEvent(tx, {
          worldId: loaded.row.worldId,
          type: CONSTRUCTION_COMPLETE,
          dueAt: building.completesAt,
          payload: { houseId, buildingId: building.id } satisfies ConstructionPayload,
        });
      }
      return { ok: true, value: toHouseView(loaded.row, house, now) };
    });

    if (result.ok) {
      const pending = result.value.buildings.find((b) => b.completesAt !== null);
      if (pending?.completesAt) this.onScheduled(pending.completesAt);
    }
    return result;
  }
}
