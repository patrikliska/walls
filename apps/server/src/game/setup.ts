import { randomUUID } from "node:crypto";
import {
  BALANCE,
  generateCityLayout,
  pickStartingPlots,
  startingHouseState,
  type DistrictIndex,
} from "@hradby/rules";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { Db, DbOrTx } from "../db/client.ts";
import { cities, houses, plots, worlds } from "../db/schema.ts";
import { saveHouse } from "./repository.ts";

export async function createWorld(db: DbOrTx, name: string, now: number): Promise<string> {
  const [world] = await db
    .insert(worlds)
    .values({ name, startsAt: new Date(now), endsAt: new Date(now + BALANCE.season.durationMs) })
    .returning({ id: worlds.id });
  if (!world) throw new Error("World insert returned nothing");
  return world.id;
}

/** Creates a city with every plot of the fixed layout. */
export async function createCity(db: DbOrTx, worldId: string, name: string): Promise<string> {
  const [city] = await db.insert(cities).values({ worldId, name }).returning({ id: cities.id });
  if (!city) throw new Error("City insert returned nothing");
  const layout = generateCityLayout();
  await db.insert(plots).values(layout.plots.map((p) => ({ worldId, cityId: city.id, ...p })));
  return city.id;
}

/** Adds a house to the district with the fewest houses and gives it its starting plots and buildings. */
export async function createHouse(db: DbOrTx, cityId: string, name: string, now: number): Promise<string> {
  const [city] = await db.select().from(cities).where(eq(cities.id, cityId));
  if (!city) throw new Error(`City ${cityId} not found`);

  const counts = await db
    .select({ district: houses.district, count: sql<number>`count(*)::int` })
    .from(houses)
    .where(eq(houses.cityId, cityId))
    .groupBy(houses.district);
  const districts = [0, 1, 2, 3] as const;
  const district: DistrictIndex = districts.reduce((best, d) => {
    const count = (d: number) => counts.find((c) => c.district === d)?.count ?? 0;
    return count(d) < count(best) ? d : best;
  }, 0 as DistrictIndex);

  const cityPlots = await db.select().from(plots).where(eq(plots.cityId, cityId));
  const taken = await db
    .select({ x: plots.x, y: plots.y })
    .from(plots)
    .where(and(eq(plots.cityId, cityId), isNotNull(plots.ownerHouseId)));
  const picked = pickStartingPlots(generateCityLayout(), district, new Set(taken.map((p) => `${p.x},${p.y}`)));
  const pickedRows = picked.map((spec) => {
    const row = cityPlots.find((p) => p.x === spec.x && p.y === spec.y);
    if (!row) throw new Error(`Plot ${spec.x},${spec.y} missing in city ${cityId}`);
    return row;
  });

  const state = startingHouseState(
    now,
    pickedRows.filter((p) => p.kind === "city").map((p) => p.id),
    BALANCE.house.startingBuildings.map(() => randomUUID()),
  );

  const [row] = await db
    .insert(houses)
    .values({
      worldId: city.worldId,
      cityId,
      name,
      district,
      retinue: state.retinue,
      resources: state.resources,
      settledAt: new Date(state.settledAt),
    })
    .returning();
  if (!row) throw new Error("House insert returned nothing");

  for (const plot of pickedRows) {
    await db.update(plots).set({ ownerHouseId: row.id }).where(eq(plots.id, plot.id));
  }
  await saveHouse(db, row, state);
  return row.id;
}

export interface DevPlayer {
  worldId: string;
  cityId: string;
  houseId: string;
}

/** M1 has no accounts: one dev house in one city, created on first start. */
export async function ensureDevPlayer(db: Db, now: number): Promise<DevPlayer> {
  const [existing] = await db.select().from(houses).limit(1);
  if (existing) return { worldId: existing.worldId, cityId: existing.cityId, houseId: existing.id };

  return db.transaction(async (tx) => {
    const worldId = await createWorld(tx, "Dev", now);
    const cityId = await createCity(tx, worldId, "Vranov");
    const houseId = await createHouse(tx, cityId, "Rod Vydrů", now);
    return { worldId, cityId, houseId };
  });
}
