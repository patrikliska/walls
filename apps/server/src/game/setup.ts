import { randomUUID } from "node:crypto";
import {
  BALANCE,
  generateCityLayout,
  pickStartingPlots,
  startingHouseState,
  type DistrictIndex,
} from "@hradby/rules";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Db, DbOrTx } from "../db/client.ts";
import { buildings, cities, houses, plots, worlds } from "../db/schema.ts";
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
  // Taken: owned by a house, or holding a shared building (those plots have no owner).
  const built = new Set(
    (await db.select({ plotId: buildings.plotId }).from(buildings).where(eq(buildings.cityId, cityId))).map((b) => b.plotId),
  );
  const taken = cityPlots.filter((p) => p.ownerHouseId !== null || built.has(p.id));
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

/**
 * The world new players join: the most recent one, created when none exists. It always has at least
 * the starting cities, so a city has someone to fight before founding cities arrives in M5.
 */
export async function ensureCurrentWorld(db: Db, now: number): Promise<string> {
  return db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: worlds.id }).from(worlds).orderBy(desc(worlds.createdAt)).limit(1);
    const worldId = existing?.id ?? (await createWorld(tx, "Svět 1", now));
    const present = await tx.select({ id: cities.id }).from(cities).where(eq(cities.worldId, worldId));
    for (let i = present.length; i < BALANCE.world.startingCities; i++) {
      await createCity(tx, worldId, CITY_NAMES[i % CITY_NAMES.length] ?? "Město");
    }
    return worldId;
  });
}

/** The cities of a world with how many houses each has, oldest first. */
export async function listCities(db: DbOrTx, worldId: string) {
  return db
    .select({
      id: cities.id,
      name: cities.name,
      // Spelled out: inside a subquery drizzle leaves column names unqualified, which would compare houses.id.
      houseCount: sql<number>`(select count(*)::int from "houses" where "houses"."city_id" = "cities"."id")`,
    })
    .from(cities)
    .where(eq(cities.worldId, worldId))
    .orderBy(asc(cities.createdAt), asc(cities.id));
}

export type JoinResult =
  | { ok: true; houseId: string; cityId: string }
  | { ok: false; error: "already_joined" | "city_full" | "not_found" };

/**
 * Gives a user a house in the world: in the chosen city, or else in the oldest city with room, or in a new city
 * when all are full.
 */
export async function joinWorld(
  db: Db,
  worldId: string,
  userId: string,
  houseName: string,
  now: number,
  chosenCityId?: string,
): Promise<JoinResult> {
  return db.transaction(async (tx) => {
    const [already] = await tx
      .select({ id: houses.id })
      .from(houses)
      .where(and(eq(houses.worldId, worldId), eq(houses.userId, userId)));
    if (already) return { ok: false as const, error: "already_joined" as const };

    const cityRows = await listCities(tx, worldId);
    if (chosenCityId) {
      const chosen = cityRows.find((c) => c.id === chosenCityId);
      if (!chosen) return { ok: false as const, error: "not_found" as const };
      if (chosen.houseCount >= BALANCE.city.maxHouses) return { ok: false as const, error: "city_full" as const };
    }
    let cityId = chosenCityId ?? cityRows.find((c) => c.houseCount < BALANCE.city.maxHouses)?.id;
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
    if (count >= BALANCE.city.maxHouses) {
      if (chosenCityId) return { ok: false as const, error: "city_full" as const };
      throw new Error("City filled up during join; retry");
    }

    const houseId = await createHouse(tx, cityId, houseName, now, userId);
    return { ok: true as const, houseId, cityId };
  });
}
