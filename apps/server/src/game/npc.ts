/**
 * NPC houses and shares in the database (M7): creating a city's NPC houses, reading what they and the players'
 * houses own, and turning that into influence and dividends with the rules in `@hradby/rules`.
 * No imports from the services, so the repository can use it.
 */
import {
  cityInfluence,
  dividendRate,
  generateCityLayout,
  npcEstates,
  npcLevel,
  propertyValue,
  type BuildingType,
  type CityInfluence,
  type PlotKind,
} from "@hradby/rules";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { DbOrTx } from "../db/client.ts";
import { buildings, cities, houses, npcHouses, plots, shareHoldings } from "../db/schema.ts";

export type NpcRow = typeof npcHouses.$inferSelect;

/**
 * Gives a city its NPC houses unless it has them: on the plots nearest the square that nobody owns or built on
 * yet. New cities get them when created; cities from before M7 on the next start of the server.
 */
export async function ensureNpcHouses(db: DbOrTx, worldId: string, cityId: string, now: number): Promise<void> {
  const [existing] = await db.select({ id: npcHouses.id }).from(npcHouses).where(eq(npcHouses.cityId, cityId)).limit(1);
  if (existing) return;
  // Camps of exiles (M8) have none, also once they have grown into cities.
  const [city] = await db.select({ campOf: cities.campOfCityId, layout: cities.layout }).from(cities).where(eq(cities.id, cityId));
  if (!city || city.campOf !== null) return;
  const cityPlots = await db.select().from(plots).where(eq(plots.cityId, cityId));
  const built = new Set(
    (await db.select({ plotId: buildings.plotId }).from(buildings).where(eq(buildings.cityId, cityId))).map((b) => b.plotId),
  );
  const taken = new Set(
    cityPlots.filter((p) => p.ownerHouseId !== null || p.npcHouseId !== null || built.has(p.id)).map((p) => `${p.x},${p.y}`),
  );
  const plotAt = new Map(cityPlots.map((p) => [`${p.x},${p.y}`, p]));
  for (const estate of npcEstates(generateCityLayout(city.layout), taken)) {
    const [npc] = await db
      .insert(npcHouses)
      .values({ worldId, cityId, name: estate.name, district: estate.district, createdAt: new Date(now) })
      .returning({ id: npcHouses.id });
    if (!npc) throw new Error("NPC house insert returned nothing");
    for (const [order, item] of estate.plots.entries()) {
      const plot = plotAt.get(`${item.plot.x},${item.plot.y}`);
      if (!plot) continue;
      await db.update(plots).set({ npcHouseId: npc.id }).where(eq(plots.id, plot.id));
      await db.insert(buildings).values({
        id: randomUUID(),
        worldId,
        cityId,
        npcHouseId: npc.id,
        plotId: plot.id,
        type: item.type,
        level: item.level,
        status: "active",
        workOrder: order,
        createdAt: new Date(now),
      });
    }
  }
}

/** An NPC house still standing, with its estate's value now and its base value (which sets the dividends). */
export interface NpcEstateNow {
  row: NpcRow;
  value: number;
  baseValue: number;
  /** Shares held by players' houses. */
  holders: Map<string, number>;
  held: number;
}

/** The NPC houses of a city that have not been taken over, with their values and holders. */
export async function standingNpcs(db: DbOrTx, cityId: string, now: number): Promise<NpcEstateNow[]> {
  const rows = await db
    .select()
    .from(npcHouses)
    .where(and(eq(npcHouses.cityId, cityId), isNull(npcHouses.takenByHouseId)))
    .orderBy(npcHouses.district);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [buildingRows, plotRows, holdingRows] = await Promise.all([
    db.select().from(buildings).where(inArray(buildings.npcHouseId, ids)),
    db.select({ npcHouseId: plots.npcHouseId, kind: plots.kind }).from(plots).where(inArray(plots.npcHouseId, ids)),
    db.select().from(shareHoldings).where(inArray(shareHoldings.npcHouseId, ids)),
  ]);
  return rows.map((row) => {
    const mine = buildingRows.filter((b) => b.npcHouseId === row.id);
    const plotKinds = plotRows.filter((p) => p.npcHouseId === row.id).map((p) => p.kind as PlotKind);
    const age = now - row.createdAt.getTime();
    const value = propertyValue({
      plots: plotKinds,
      buildings: mine.map((b) => ({ type: b.type as BuildingType, level: npcLevel(b.level, age) })),
    });
    const baseValue = propertyValue({
      plots: plotKinds,
      buildings: mine.map((b) => ({ type: b.type as BuildingType, level: b.level })),
    });
    const holders = new Map(holdingRows.filter((h) => h.npcHouseId === row.id && h.count > 0).map((h) => [h.houseId, h.count]));
    const held = [...holders.values()].reduce((a, b) => a + b, 0);
    return { row, value, baseValue, holders, held };
  });
}

/**
 * Silver per game hour each house receives in dividends. Dividends follow the NPC house's base value, which
 * never changes, so a house's income changes only when its holdings do (and those settle it first).
 */
export async function dividendIncome(db: DbOrTx, houseIds: readonly string[]): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (houseIds.length === 0) return result;
  const holdings = await db
    .select({ npcHouseId: shareHoldings.npcHouseId, houseId: shareHoldings.houseId, count: shareHoldings.count })
    .from(shareHoldings)
    .where(inArray(shareHoldings.houseId, [...houseIds]));
  if (holdings.length === 0) return result;
  const npcIds = [...new Set(holdings.map((h) => h.npcHouseId))];
  const [buildingRows, plotRows] = await Promise.all([
    db.select().from(buildings).where(inArray(buildings.npcHouseId, npcIds)),
    db.select({ npcHouseId: plots.npcHouseId, kind: plots.kind }).from(plots).where(inArray(plots.npcHouseId, npcIds)),
  ]);
  const base = new Map(
    npcIds.map((id) => [
      id,
      propertyValue({
        plots: plotRows.filter((p) => p.npcHouseId === id).map((p) => p.kind as PlotKind),
        buildings: buildingRows.filter((b) => b.npcHouseId === id).map((b) => ({ type: b.type as BuildingType, level: b.level })),
      }),
    ]),
  );
  for (const h of holdings) {
    result.set(h.houseId, (result.get(h.houseId) ?? 0) + dividendRate(base.get(h.npcHouseId) ?? 0, h.count));
  }
  return result;
}

/** Influence points of what each house of a city owns: its plots and its built buildings. */
export async function houseProperties(db: DbOrTx, cityId: string): Promise<Map<string, number>> {
  const [houseRows, plotRows, buildingRows] = await Promise.all([
    db.select({ id: houses.id }).from(houses).where(eq(houses.cityId, cityId)),
    db
      .select({ owner: plots.ownerHouseId, kind: plots.kind })
      .from(plots)
      .where(and(eq(plots.cityId, cityId), isNotNull(plots.ownerHouseId))),
    db
      .select({ houseId: buildings.houseId, type: buildings.type, level: buildings.level })
      .from(buildings)
      .where(and(eq(buildings.cityId, cityId), isNotNull(buildings.houseId))),
  ]);
  return new Map(
    houseRows.map((h) => [
      h.id,
      propertyValue({
        plots: plotRows.filter((p) => p.owner === h.id).map((p) => p.kind as PlotKind),
        buildings: buildingRows
          .filter((b) => b.houseId === h.id && b.level > 0)
          .map((b) => ({ type: b.type as BuildingType, level: b.level })),
      }),
    ]),
  );
}

/** A city's influence now, with the NPC houses it was computed from. */
export async function loadInfluence(
  db: DbOrTx,
  cityId: string,
  now: number,
): Promise<{ influence: CityInfluence; npcs: NpcEstateNow[] }> {
  const [properties, npcs] = await Promise.all([houseProperties(db, cityId), standingNpcs(db, cityId, now)]);
  const influence = cityInfluence({
    houses: [...properties].map(([id, property]) => ({
      id,
      property,
      shares: new Map(npcs.map((n) => [n.row.id, n.holders.get(id) ?? 0])),
    })),
    npcs: npcs.map((n) => ({ id: n.row.id, property: n.value })),
  });
  return { influence, npcs };
}
