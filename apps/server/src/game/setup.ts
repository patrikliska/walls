import { randomUUID } from "node:crypto";
import {
  BALANCE,
  generateCityLayout,
  pickStartingPlots,
  startingHouseState,
  type DistrictIndex,
} from "@hradby/rules";
import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { Db, DbOrTx } from "../db/client.ts";
import { cities, houses, plots, worlds } from "../db/schema.ts";
import { lockCity, saveHouse } from "./repository.ts";

/** Placeholder names for cities created automatically until players found their own in M5. */
const CITY_NAMES = ["Vranov", "Lipník", "Hradec", "Kamenice", "Bystřice", "Rožnov", "Telč", "Strakonice"];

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

/**
 * Adds a house to the district with the fewest houses and gives it its starting plots and buildings.
 * The caller must hold the city lock.
 */
export async function createHouse(
  db: DbOrTx,
  cityId: string,
  name: string,
  now: number,
  userId: string | null = null,
): Promise<string> {
  const [city] = await db.select().from(cities).where(eq(cities.id, cityId));
  if (!city) throw new Error(`City ${cityId} not found`);

  const counts = await db
    .select({ district: houses.district, count: sql<number>`count(*)::int` })
    .from(houses)
    .where(eq(houses.cityId, cityId))
    .groupBy(houses.district);
  const count = (d: number) => counts.find((c) => c.district === d)?.count ?? 0;
  const district = ([0, 1, 2, 3] as const).reduce<DistrictIndex>((best, d) => (count(d) < count(best) ? d : best), 0);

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
    city.taxRate,
  );

  const [row] = await db
    .insert(houses)
    .values({
      worldId: city.worldId,
      cityId,
      userId,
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

/** The world new players join: the most recent one. Created with its first city when none exists. */
export async function ensureCurrentWorld(db: Db, now: number): Promise<string> {
  const [existing] = await db.select({ id: worlds.id }).from(worlds).orderBy(desc(worlds.createdAt)).limit(1);
  if (existing) return existing.id;
  return db.transaction(async (tx) => {
    const worldId = await createWorld(tx, "Svět 1", now);
    await createCity(tx, worldId, CITY_NAMES[0] ?? "Město");
    return worldId;
  });
}

/**
 * Gives a user a house in the world: in the oldest city with room, or in a new city when all are full.
 * Returns null when the user already has a house there.
 */
export async function joinWorld(
  db: Db,
  worldId: string,
  userId: string,
  houseName: string,
  now: number,
): Promise<{ houseId: string; cityId: string } | null> {
  return db.transaction(async (tx) => {
    const [already] = await tx
      .select({ id: houses.id })
      .from(houses)
      .where(and(eq(houses.worldId, worldId), eq(houses.userId, userId)));
    if (already) return null;

    const cityRows = await tx
      .select({ id: cities.id, houses: sql<number>`(select count(*)::int from ${houses} where ${houses.cityId} = ${cities.id})` })
      .from(cities)
      .where(eq(cities.worldId, worldId))
      .orderBy(asc(cities.createdAt));
    let cityId = cityRows.find((c) => c.houses < BALANCE.city.maxHouses)?.id;
    if (!cityId) {
      const name = CITY_NAMES[cityRows.length % CITY_NAMES.length] ?? "Město";
      cityId = await createCity(tx, worldId, cityRows.length < CITY_NAMES.length ? name : `${name} ${cityRows.length + 1}`);
    }

    await lockCity(tx, cityId);
    // Re-check under the lock: another join may have filled the city meanwhile.
    const [{ count } = { count: 0 }] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(houses)
      .where(eq(houses.cityId, cityId));
    if (count >= BALANCE.city.maxHouses) throw new Error("City filled up during join; retry");

    const houseId = await createHouse(tx, cityId, houseName, now, userId);
    return { houseId, cityId };
  });
}
