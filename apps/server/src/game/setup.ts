import { randomUUID } from "node:crypto";
import {
  BALANCE,
  firstFreeSite,
  generateCityLayout,
  pickStartingPlots,
  startingHouseState,
  validateCityName,
  validateSite,
  type DistrictIndex,
  type FoundingError,
  type ResourceId,
} from "@hradby/rules";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Db, DbOrTx, Tx } from "../db/client.ts";
import { buildings, cities, houses, plots, scheduledEvents, worlds } from "../db/schema.ts";
import { scheduleEvent } from "../events/queue.ts";
import { ensureNpcHouses } from "./npc.ts";
import { lockCity, saveHouse } from "./repository.ts";

/** Names for the cities a world starts with and for cities created when every city is full. */
const CITY_NAMES = ["Vranov", "Lipník", "Hradec", "Kamenice", "Bystřice", "Rožnov", "Telč", "Strakonice"];

/** Event that ends a world's season; handled in `season.ts`. */
export const SEASON_END = "season_end";
/** Daily event that takes the upkeep from every treasury of a world; handled in `upkeep.ts`. */
export const TREASURY_UPKEEP = "treasury_upkeep";

/** A new world, whose season ends after `BALANCE.season.durationMs`. Call `startSeason` to schedule that end. */
export async function createWorld(db: DbOrTx, name: string, now: number): Promise<string> {
  const [world] = await db
    .insert(worlds)
    .values({ name, startsAt: new Date(now), endsAt: new Date(now + BALANCE.season.durationMs) })
    .returning({ id: worlds.id });
  if (!world) throw new Error("World insert returned nothing");
  return world.id;
}

/**
 * Schedules the end of a world's season and its first treasury upkeep (a day after `now`), each unless it is
 * already scheduled. Returns when the season ends.
 */
export async function startSeason(db: DbOrTx, worldId: string, now: number): Promise<number> {
  const [world] = await db.select().from(worlds).where(eq(worlds.id, worldId));
  if (!world) throw new Error(`World ${worldId} missing`);
  const dueAt = world.endsAt.getTime();
  const [pending] = await db
    .select({ id: scheduledEvents.id })
    .from(scheduledEvents)
    .where(and(eq(scheduledEvents.worldId, worldId), eq(scheduledEvents.type, SEASON_END), eq(scheduledEvents.status, "pending")));
  if (!pending) await scheduleEvent(db, { worldId, type: SEASON_END, dueAt, payload: { worldId } });
  const [upkeep] = await db
    .select({ id: scheduledEvents.id })
    .from(scheduledEvents)
    .where(
      and(eq(scheduledEvents.worldId, worldId), eq(scheduledEvents.type, TREASURY_UPKEEP), eq(scheduledEvents.status, "pending")),
    );
  const upkeepAt = now + BALANCE.treasury.upkeepIntervalMs;
  if (!upkeep && upkeepAt < dueAt) {
    await scheduleEvent(db, { worldId, type: TREASURY_UPKEEP, dueAt: upkeepAt, payload: { worldId } });
  }
  return dueAt;
}

/** The world players play in now: the most recently created one. */
export async function currentWorldId(db: DbOrTx): Promise<string | null> {
  const [row] = await db.select({ id: worlds.id }).from(worlds).orderBy(desc(worlds.createdAt)).limit(1);
  return row?.id ?? null;
}

async function takenSites(db: DbOrTx, worldId: string): Promise<Set<number>> {
  const rows = await db.select({ site: cities.site }).from(cities).where(eq(cities.worldId, worldId));
  return new Set(rows.map((r) => r.site));
}

/**
 * Creates a city with every plot of the fixed layout, on the given site of the regional map or the first free one.
 * `foundedAt` is set for cities founded by players (they are protected for a while).
 */
export async function createCity(
  db: DbOrTx,
  worldId: string,
  name: string,
  options: { site?: number; foundedAt?: number; campOf?: string } = {},
): Promise<string> {
  const site = options.site ?? firstFreeSite(await takenSites(db, worldId));
  if (site === null) throw new Error(`World ${worldId} has no free site`);
  // A camp of exiles (M8) starts like any city, without walls or gates; it only remembers where they came from.
  const camp = options.campOf ? { campOfCityId: options.campOf } : {};
  // Every city of a world has the world's plan (M9: blocks in new worlds, the classic grid in older ones).
  const [world] = await db.select({ startsAt: worlds.startsAt, layout: worlds.layout }).from(worlds).where(eq(worlds.id, worldId));
  const kind = world?.layout ?? "classic";
  const [city] = await db
    .insert(cities)
    .values({ worldId, name, site, layout: kind, foundedAt: options.foundedAt === undefined ? null : new Date(options.foundedAt), ...camp })
    .returning({ id: cities.id });
  if (!city) throw new Error("City insert returned nothing");
  const layout = generateCityLayout(kind);
  await db.insert(plots).values(layout.plots.map((p) => ({ worldId, cityId: city.id, ...p })));
  // Its NPC houses grow from its founding, or from the start of the season for the cities a world begins with.
  await ensureNpcHouses(db, worldId, city.id, options.foundedAt ?? world?.startsAt.getTime() ?? 0);
  return city.id;
}

/** A world with its starting cities and its season scheduled; returns the world and when its season ends. */
export async function createSeasonWorld(db: DbOrTx, name: string, now: number): Promise<{ worldId: string; endsAt: number }> {
  const worldId = await createWorld(db, name, now);
  // The starting cities are founded with the world, so they share the protection of the first days.
  for (let i = 0; i < BALANCE.world.startingCities; i++) {
    await createCity(db, worldId, CITY_NAMES[i % CITY_NAMES.length] ?? "Město", { foundedAt: now });
  }
  return { worldId, endsAt: await startSeason(db, worldId, now) };
}

/** The district with the fewest houses and the free plots a house arriving there starts with. */
async function startingPlace(db: DbOrTx, cityId: string): Promise<{ district: DistrictIndex; plots: (typeof plots.$inferSelect)[] }> {
  const counts = await db
    .select({ district: houses.district, count: sql<number>`count(*)::int` })
    .from(houses)
    .where(eq(houses.cityId, cityId))
    .groupBy(houses.district);
  const count = (d: number) => counts.find((c) => c.district === d)?.count ?? 0;
  const district = ([0, 1, 2, 3] as const).reduce<DistrictIndex>((best, d) => (count(d) < count(best) ? d : best), 0);

  const cityPlots = await db.select().from(plots).where(eq(plots.cityId, cityId));
  // Taken: owned by a house or an NPC house, or holding a shared building (those plots have no owner).
  const built = new Set(
    (await db.select({ plotId: buildings.plotId }).from(buildings).where(eq(buildings.cityId, cityId))).map((b) => b.plotId),
  );
  const taken = cityPlots.filter((p) => p.ownerHouseId !== null || p.npcHouseId !== null || built.has(p.id));
  const [city] = await db.select({ layout: cities.layout }).from(cities).where(eq(cities.id, cityId));
  const layout = generateCityLayout(city?.layout ?? "classic");
  const picked = pickStartingPlots(layout, district, new Set(taken.map((p) => `${p.x},${p.y}`)));
  const pickedRows = picked.map((spec) => {
    const row = cityPlots.find((p) => p.x === spec.x && p.y === spec.y);
    if (!row) throw new Error(`Plot ${spec.x},${spec.y} missing in city ${cityId}`);
    return row;
  });
  return { district, plots: pickedRows };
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
  const { district, plots: pickedRows } = await startingPlace(db, cityId);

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
 * Moves an existing house into another city, where it starts over like a new house (an exile, M8): starting
 * plots and buildings, the given stores, its men at home. Whatever it owned where it was must be gone already.
 * The caller holds the locks of both cities.
 */
export async function moveHouse(
  db: DbOrTx,
  houseId: string,
  cityId: string,
  now: number,
  carried: { resources: Record<ResourceId, number>; retinue: number; produced: number },
): Promise<void> {
  const [city] = await db.select().from(cities).where(eq(cities.id, cityId));
  if (!city) throw new Error(`City ${cityId} not found`);
  const { district, plots: pickedRows } = await startingPlace(db, cityId);
  const fresh = startingHouseState(
    now,
    pickedRows.filter((p) => p.kind === "city").map((p) => p.id),
    BALANCE.house.startingBuildings.map(() => randomUUID()),
    city.taxRate,
  );
  const state = { ...fresh, ...carried };
  const [row] = await db
    .update(houses)
    .set({
      cityId,
      district,
      retinue: state.retinue,
      retinueAway: 0,
      defensePost: "wall",
      sortie: false,
      resources: state.resources,
      settledAt: new Date(now),
      lordCooldownUntil: null,
    })
    .where(eq(houses.id, houseId))
    .returning();
  if (!row) throw new Error(`House ${houseId} missing`);
  for (const plot of pickedRows) {
    await db.update(plots).set({ ownerHouseId: row.id }).where(eq(plots.id, plot.id));
  }
  await saveHouse(db, row, state);
}

/**
 * The world new players join: the most recent one, created when none exists. It always has at least the
 * starting cities and its season end scheduled (worlds from before M5 get it on the next start).
 */
export async function ensureCurrentWorld(db: Db, now: number): Promise<string> {
  return db.transaction(async (tx) => {
    const existing = await currentWorldId(tx);
    if (!existing) return (await createSeasonWorld(tx, "Svět 1", now)).worldId;
    const present = await tx.select({ id: cities.id }).from(cities).where(eq(cities.worldId, existing));
    for (let i = present.length; i < BALANCE.world.startingCities; i++) {
      await createCity(tx, existing, CITY_NAMES[i % CITY_NAMES.length] ?? "Město");
    }
    const [world] = await tx.select({ status: worlds.status }).from(worlds).where(eq(worlds.id, existing));
    if (world?.status === "running") await startSeason(tx, existing, now);
    // Cities from before M7 get their NPC houses now.
    for (const city of await tx.select({ id: cities.id }).from(cities).where(eq(cities.worldId, existing))) {
      await ensureNpcHouses(tx, existing, city.id, now);
    }
    return existing;
  });
}

/** The cities of a world with how many houses each has, in the order of their sites. */
export async function listCities(db: DbOrTx, worldId: string) {
  return db
    .select({
      id: cities.id,
      name: cities.name,
      site: cities.site,
      // Spelled out: inside a subquery drizzle leaves column names unqualified, which would compare houses.id.
      houseCount: sql<number>`(select count(*)::int from "houses" where "houses"."city_id" = "cities"."id")`,
      campOf: cities.campOfCityId,
    })
    .from(cities)
    .where(eq(cities.worldId, worldId))
    .orderBy(asc(cities.site));
}

/**
 * Serializes founding and city creation within a world, so two cities never race for one site or name.
 * NO KEY UPDATE, not UPDATE: inserting any row that references the world takes KEY SHARE on it, which
 * FOR UPDATE would block for the whole world.
 */
export async function lockWorld(tx: Tx, worldId: string): Promise<void> {
  await tx.select({ id: worlds.id }).from(worlds).where(eq(worlds.id, worldId)).for("no key update");
}

async function hasHouse(tx: Tx, worldId: string, userId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: houses.id })
    .from(houses)
    .where(and(eq(houses.worldId, worldId), eq(houses.userId, userId)));
  return !!row;
}

export type JoinResult =
  | { ok: true; houseId: string; cityId: string }
  | { ok: false; error: "already_joined" | "city_full" | "not_found" | "world_full" };

/**
 * Gives a user a house in the world: in the chosen city, or else in the oldest city with room, or in a new city
 * on the first free site when all are full.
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
    await lockWorld(tx, worldId);
    if (await hasHouse(tx, worldId, userId)) return { ok: false as const, error: "already_joined" as const };

    const cityRows = await listCities(tx, worldId);
    if (chosenCityId) {
      const chosen = cityRows.find((c) => c.id === chosenCityId);
      if (!chosen) return { ok: false as const, error: "not_found" as const };
      if (chosen.houseCount >= BALANCE.city.maxHouses) return { ok: false as const, error: "city_full" as const };
    }
    // Nobody lands in a camp of exiles (M8) without choosing it.
    let cityId = chosenCityId ?? cityRows.find((c) => c.houseCount < BALANCE.city.maxHouses && c.campOf === null)?.id;
    if (!cityId) {
      if (firstFreeSite(new Set(cityRows.map((c) => c.site))) === null) return { ok: false as const, error: "world_full" as const };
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

export type FoundResult =
  | { ok: true; houseId: string; cityId: string }
  | { ok: false; error: "already_joined" | "city_name_taken" | FoundingError };

/** A player founds a new city on a free site of the regional map; their house is its first. */
export async function foundCity(
  db: Db,
  worldId: string,
  userId: string,
  request: { houseName: string; cityName: string; site: number },
  now: number,
): Promise<FoundResult> {
  return db.transaction(async (tx) => {
    await lockWorld(tx, worldId);
    if (await hasHouse(tx, worldId, userId)) return { ok: false as const, error: "already_joined" as const };
    const cityName = request.cityName.trim();
    const invalid = validateCityName(cityName) ?? validateSite(request.site, await takenSites(tx, worldId));
    if (invalid) return { ok: false as const, error: invalid };
    const [sameName] = await tx
      .select({ id: cities.id })
      .from(cities)
      .where(and(eq(cities.worldId, worldId), sql`lower(${cities.name}) = lower(${cityName})`));
    if (sameName) return { ok: false as const, error: "city_name_taken" as const };

    const cityId = await createCity(tx, worldId, cityName, { site: request.site, foundedAt: now });
    await lockCity(tx, cityId);
    const houseId = await createHouse(tx, cityId, request.houseName, now, userId);
    return { ok: true as const, houseId, cityId };
  });
}
