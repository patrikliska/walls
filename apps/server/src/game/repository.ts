import {
  RESOURCE_IDS,
  emptyResources,
  settle,
  withResources,
  type BuildingState,
  type BuildingType,
  type HouseState,
} from "@hradby/rules";
import { eq, inArray } from "drizzle-orm";
import type { DbOrTx } from "../db/client.ts";
import { buildings, cities, houses } from "../db/schema.ts";
import { dividendIncome } from "./npc.ts";

export type HouseRow = typeof houses.$inferSelect;
export type BuildingRow = typeof buildings.$inferSelect;
export type CityRow = typeof cities.$inferSelect;

export function toBuildingState(row: BuildingRow): BuildingState {
  return {
    id: row.id,
    type: row.type as BuildingType,
    plotId: row.plotId,
    level: row.level,
    status: row.status,
    completesAt: row.completesAt ? row.completesAt.getTime() : null,
    order: row.workOrder,
  };
}

export interface LoadedHouse {
  row: HouseRow;
  state: HouseState;
}

function toState(row: HouseRow, city: CityRow, buildingRows: BuildingRow[], dividends = 0): HouseState {
  return {
    resources: withResources(row.resources),
    settledAt: row.settledAt.getTime(),
    retinue: row.retinue,
    away: row.retinueAway,
    buildings: buildingRows.map(toBuildingState),
    taxRate: city.taxRate,
    // Tax is handed to the treasury on every save, so a stored house never owes any.
    taxOwed: emptyResources(),
    produced: row.produced,
    // Dividends of NPC shares, derived from the holdings (M7).
    ...(dividends > 0 ? { income: { silver: dividends } } : {}),
  };
}

/**
 * Locks a city row. Every transaction that changes game state locks the city first and its houses
 * after (sorted by id), so concurrent transactions never deadlock.
 */
export async function lockCity(db: DbOrTx, cityId: string): Promise<CityRow | null> {
  const [row] = await db.select().from(cities).where(eq(cities.id, cityId)).for("update");
  return row ?? null;
}

/** Locks several cities in id order (a siege touches two), before any of their houses. */
export async function lockCities(db: DbOrTx, cityIds: readonly string[]): Promise<Map<string, CityRow>> {
  const result = new Map<string, CityRow>();
  for (const id of [...new Set(cityIds)].toSorted()) {
    const row = await lockCity(db, id);
    if (row) result.set(id, row);
  }
  return result;
}

/** Loads a house and its buildings; with `lock` the house row stays locked until the transaction ends. */
export async function loadHouse(db: DbOrTx, houseId: string, lock = false): Promise<LoadedHouse | null> {
  const query = db.select().from(houses).where(eq(houses.id, houseId));
  const [row] = lock ? await query.for("update") : await query;
  if (!row) return null;
  const [[city], buildingRows, dividends] = await Promise.all([
    db.select().from(cities).where(eq(cities.id, row.cityId)),
    db.select().from(buildings).where(eq(buildings.houseId, houseId)),
    dividendIncome(db, [houseId]),
  ]);
  if (!city) throw new Error(`City ${row.cityId} missing`);
  return { row, state: toState(row, city, buildingRows, dividends.get(houseId) ?? 0) };
}

/** Loads several houses, locking them in id order. */
export async function loadHousesLocked(db: DbOrTx, houseIds: readonly string[]): Promise<Map<string, LoadedHouse>> {
  const result = new Map<string, LoadedHouse>();
  for (const id of [...new Set(houseIds)].toSorted()) {
    const loaded = await loadHouse(db, id, true);
    if (loaded) result.set(id, loaded);
  }
  return result;
}

/** Every house of a city with its state, unlocked; used to preview tax owed to the treasury. */
export async function loadCityHouses(db: DbOrTx, city: CityRow): Promise<LoadedHouse[]> {
  const rows = await db.select().from(houses).where(eq(houses.cityId, city.id));
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [buildingRows, dividends] = await Promise.all([
    db.select().from(buildings).where(inArray(buildings.houseId, ids)),
    dividendIncome(db, ids),
  ]);
  return rows.map((row) => ({
    row,
    state: toState(
      row,
      city,
      buildingRows.filter((b) => b.houseId === row.id),
      dividends.get(row.id) ?? 0,
    ),
  }));
}

/**
 * Settles every house of a city up to `now`, moving all tax owed into the stored treasury, and returns
 * the city row with the full treasury. Needed before spending from the treasury or changing the tax rate.
 * The caller must hold the city lock.
 */
export async function flushTreasury(db: DbOrTx, cityId: string, now: number): Promise<CityRow> {
  const rows = await db.select({ id: houses.id }).from(houses).where(eq(houses.cityId, cityId));
  const loaded = await loadHousesLocked(
    db,
    rows.map((r) => r.id),
  );
  for (const { row, state } of loaded.values()) {
    await saveHouse(db, row, settle(state, now));
  }
  const [city] = await db.select().from(cities).where(eq(cities.id, cityId));
  if (!city) throw new Error(`City ${cityId} missing`);
  return city;
}

/**
 * Writes the house's resources and buildings back and moves the tax it owes into the city treasury.
 * The caller must hold the city lock.
 */
export async function saveHouse(db: DbOrTx, row: HouseRow, state: HouseState): Promise<void> {
  await db
    .update(houses)
    .set({ resources: state.resources, settledAt: new Date(state.settledAt), retinue: state.retinue, retinueAway: state.away, produced: state.produced })
    .where(eq(houses.id, row.id));

  if (RESOURCE_IDS.some((r) => state.taxOwed[r] > 0)) {
    const [city] = await db.select({ treasury: cities.treasury }).from(cities).where(eq(cities.id, row.cityId));
    const treasury = withResources(city?.treasury ?? {});
    for (const r of RESOURCE_IDS) treasury[r] += state.taxOwed[r];
    await db.update(cities).set({ treasury }).where(eq(cities.id, row.cityId));
  }

  for (const b of state.buildings) {
    const values = {
      level: b.level,
      status: b.status,
      completesAt: b.completesAt === null ? null : new Date(b.completesAt),
      workOrder: b.order,
    };
    await db
      .insert(buildings)
      .values({
        id: b.id,
        worldId: row.worldId,
        cityId: row.cityId,
        houseId: row.id,
        plotId: b.plotId,
        type: b.type,
        ...values,
      })
      .onConflictDoUpdate({ target: buildings.id, set: values });
  }
}
