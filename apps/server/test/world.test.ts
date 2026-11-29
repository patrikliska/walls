import { BALANCE } from "@hradby/rules";
import type { CityView, MeView, RegionView, SeasonView, WarView } from "@hradby/shared";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cities, houses, scheduledEvents, worlds } from "../src/db/schema.ts";
import { createCity, startSeason } from "../src/game/setup.ts";
import { createTestGame, sessionCookie, type TestGame, type TestPlayer } from "./fixtures.ts";

let game: TestGame;
let otherCityId: string;
let a: TestPlayer;
let b: TestPlayer;

beforeEach(async () => {
  game = await createTestGame();
  otherCityId = await createCity(game.db, game.worldId, "Lipník");
  a = await game.player("Rod Áčko");
  b = await game.player("Rod Béčko", otherCityId);
  // Settlements of fewer houses stay out of the war (M8).
  await game.fill(game.cityId, BALANCE.war.minHouses - 1);
  await game.fill(otherCityId, BALANCE.war.minHouses - 1);
});

afterEach(async () => {
  await game.close();
});

const get = async <T>(p: { request: TestPlayer["request"] }, url: string): Promise<T> => (await p.request("GET", url)).json();

/** A signed-in user without a house yet. */
async function account(name: string) {
  const register = await game.app.inject({
    method: "POST",
    url: "/api/auth/register",
    payload: { username: `${name}_${Date.now().toString(36)}`, password: "heslo-123" },
  });
  const cookie = sessionCookie(register);
  const request = (method: "GET" | "POST" | "DELETE", url: string, payload?: Record<string, unknown>) =>
    game.app.inject(payload === undefined ? { method, url, headers: { cookie } } : { method, url, headers: { cookie }, payload });
  return { request };
}

async function pass(p: TestPlayer, action: Record<string, unknown>) {
  const response = await p.request("POST", "/api/council/proposals", action);
  expect(response.statusCode, response.body).toBe(200);
  await game.fillersVote(p.house.cityId, response.json().id);
  const vote = await p.request("POST", `/api/council/proposals/${response.json().id}/vote`, { choice: "yes" });
  expect(vote.json()).toEqual({ resolved: true });
}

describe("regional map", () => {
  it("shows every site, the cities on them and armies on the march", async () => {
    const region = await get<RegionView>(a, "/api/world/region");
    expect(region.sites).toHaveLength(BALANCE.world.sites);
    expect(region.myCityId).toBe(game.cityId);
    expect(region.cities.map((c) => [c.name, c.site, c.houseCount])).toEqual([
      ["Testov", 0, BALANCE.war.minHouses],
      ["Lipník", 1, BALANCE.war.minHouses],
    ]);
    expect(region.cities[1]).toMatchObject({ x: BALANCE.world.citySpacing, y: 0, protectedUntil: null });

    await pass(a, { type: "campaign", targetCityId: otherCityId, gate: "north" });
    const war = await get<WarView>(a, "/api/war");
    await a.request("POST", `/api/war/campaigns/${war.outgoing[0]?.id}/contribution`, { men: 2 });
    game.clock.advance(BALANCE.war.musterDurationMs);
    const marching = await get<RegionView>(b, "/api/world/region");
    expect(marching.armies).toEqual([
      expect.objectContaining({ fromCityId: game.cityId, toCityId: otherCityId, status: "marching", men: 2 }),
    ]);
  });
});

describe("founding", () => {
  it("founds a city on a free site; the new city is protected for a while", async () => {
    const founder = await account("zakladatel");
    const taken = await founder.request("POST", "/api/world/found", { houseName: "Rod Nový", cityName: "Kutná Hora", site: 1 });
    expect(taken.json()).toEqual({ error: "site_taken" });
    const sameName = await founder.request("POST", "/api/world/found", { houseName: "Rod Nový", cityName: "lipník", site: 5 });
    expect(sameName.json()).toEqual({ error: "city_name_taken" });

    const founded = await founder.request("POST", "/api/world/found", { houseName: "Rod Nový", cityName: "Kutná Hora", site: 5 });
    expect(founded.statusCode, founded.body).toBe(200);
    const me: MeView = founded.json();
    const city = await get<CityView>(founder, "/api/city");
    expect(city).toMatchObject({ id: me.house?.cityId, name: "Kutná Hora" });
    expect(city.houses.map((h) => h.name)).toEqual(["Rod Nový"]);
    expect((await founder.request("POST", "/api/world/found", { houseName: "Rod Jiný", cityName: "Jinde", site: 6 })).json()).toEqual({
      error: "already_joined",
    });

    const listed = (await get<RegionView>(a, "/api/world/region")).cities.find((c) => c.name === "Kutná Hora");
    expect(listed).toMatchObject({ site: 5, protectedUntil: game.clock.now() + BALANCE.world.foundingProtectionMs });
    const attack = { type: "campaign", targetCityId: me.house?.cityId, gate: "west" };
    // A lone founder stays out of the war (M8); with enough houses the founding protection still holds.
    expect((await a.request("POST", "/api/council/proposals", attack)).json()).toEqual({ error: "target_too_small" });
    await game.fill(me.house?.cityId ?? "", BALANCE.war.minHouses - 1);
    expect((await a.request("POST", "/api/council/proposals", attack)).json()).toEqual({ error: "target_protected" });
    game.clock.advance(BALANCE.world.foundingProtectionMs);
    expect((await a.request("POST", "/api/council/proposals", attack)).statusCode).toBe(200);
  });
});

describe("alliances", () => {
  it("needs both councils, stops attacks between allies and can be ended", async () => {
    await pass(a, { type: "alliance", cityId: otherCityId });
    expect((await get<RegionView>(a, "/api/world/region")).alliances).toEqual([{ cityId: otherCityId, status: "offered_by_us" }]);
    expect((await get<RegionView>(b, "/api/world/region")).alliances).toEqual([{ cityId: game.cityId, status: "offered_to_us" }]);
    expect((await a.request("POST", "/api/council/proposals", { type: "alliance", cityId: otherCityId })).json()).toEqual({
      error: "alliance_offered",
    });

    await pass(b, { type: "alliance", cityId: game.cityId });
    expect((await get<RegionView>(a, "/api/world/region")).alliances).toEqual([{ cityId: otherCityId, status: "active" }]);
    const attack = { type: "campaign", targetCityId: otherCityId, gate: "north" };
    expect((await a.request("POST", "/api/council/proposals", attack)).json()).toEqual({ error: "target_is_ally" });

    await pass(b, { type: "end_alliance", cityId: game.cityId });
    expect((await get<RegionView>(a, "/api/world/region")).alliances).toEqual([]);
    expect((await a.request("POST", "/api/council/proposals", attack)).statusCode).toBe(200);
    expect((await b.request("POST", "/api/council/proposals", { type: "end_alliance", cityId: game.cityId })).json()).toEqual({
      error: "not_allied",
    });
  });
});

describe("season", () => {
  it("ranks cities by vassals and houses by contribution, then starts a new world", async () => {
    // B's city is A's vassal; A's house produces grain; a vote is still open at the end.
    await game.db.update(cities).set({ overlordCityId: game.cityId, vassalSince: new Date(game.clock.now()) }).where(eq(cities.id, otherCityId));
    await game.db.update(houses).set({ battle: 3 }).where(eq(houses.id, b.house.id));
    const view = await get<CityView>(a, "/api/city");
    const rural = view.plots.filter((p) => p.ownerHouseId === a.house.id && p.kind === "rural");
    await a.request("POST", "/api/house/build", { plotId: rural[0]?.id, type: "field" });
    game.clock.advance(BALANCE.buildings.field.buildTimeMs);
    await b.request("POST", "/api/council/proposals", { type: "set_tax", rate: 0.2 });

    const live = await get<SeasonView>(a, "/api/world/season");
    expect(live.world.id).toBe(game.worldId);
    expect(live.cities.map((c) => [c.name, c.rank, c.vassals])).toEqual([
      ["Testov", 1, 1],
      ["Lipník", 2, 0],
    ]);
    // A leads its city; the houses without players that fill it up produced nothing.
    expect(live.houses[0]?.id).toBe(a.house.id);
    expect(live.houses).toHaveLength(BALANCE.war.minHouses);
    expect(live.previous).toBeNull();

    // Let the season end in an hour.
    const end = game.clock.now() + BALANCE.time.HOUR_MS;
    await game.db.update(worlds).set({ endsAt: new Date(end) }).where(eq(worlds.id, game.worldId));
    await startSeason(game.db, game.worldId, game.clock.now());
    game.clock.advance(BALANCE.time.HOUR_MS);
    await game.catchUp();

    const [old] = await game.db.select().from(worlds).where(eq(worlds.id, game.worldId));
    expect(old?.status).toBe("ended");
    const housesA = old?.results?.houses[game.cityId] ?? [];
    expect(housesA[0]?.produced).toBeCloseTo(BALANCE.buildings.field.outputs.grain);
    expect(old?.results?.houses[otherCityId]?.[0]).toMatchObject({ battle: 3, score: 3 * BALANCE.season.battleWeight });
    const pending = await game.db
      .select()
      .from(scheduledEvents)
      .where(and(eq(scheduledEvents.worldId, game.worldId), eq(scheduledEvents.status, "pending")));
    expect(pending).toEqual([]);

    // Everyone starts over in a new world and sees last season's results.
    const me: MeView = (await a.request("GET", "/api/auth/me")).json();
    expect(me.house).toBeNull();
    expect((await a.request("GET", "/api/city")).statusCode).toBe(404);
    const next = await get<SeasonView>(a, "/api/world/season");
    expect(next.world.id).not.toBe(game.worldId);
    expect(next.world.endsAt - next.world.startsAt).toBe(BALANCE.season.durationMs);
    expect(next.cities).toHaveLength(BALANCE.world.startingCities);
    expect(next.previous?.cities[0]).toMatchObject({ name: "Testov", rank: 1, vassals: 1 });
    const joined = await a.request("POST", "/api/world/join", { houseName: "Rod Áčko" });
    expect(joined.json().house).not.toBeNull();
  });
});

describe("city layouts (M9)", () => {
  it("lays the cities of a new world out in blocks, with room for 50 houses", async () => {
    const view = await get<CityView>(a, "/api/city");
    expect(view.layout.kind).toBe("blocks");
    expect(view.layout.blocks).toHaveLength(36);
    expect(view.plots.filter((p) => p.kind === "city")).toHaveLength(320);
  });

  it("keeps the classic grid in a world from before M9, also for cities founded in it later", async () => {
    await game.db.update(worlds).set({ layout: "classic" }).where(eq(worlds.id, game.worldId));
    const cityId = await createCity(game.db, game.worldId, "Starý Brod");
    const [row] = await game.db.select({ layout: cities.layout }).from(cities).where(eq(cities.id, cityId));
    expect(row?.layout).toBe("classic");
    const c = await game.player("Rod Starousedlíků", cityId);
    const view = await get<CityView>(c, "/api/city");
    expect(view.layout.kind).toBe("classic");
    expect(view.layout.blocks).toEqual([]);
    expect(view.plots.filter((p) => p.kind === "city")).toHaveLength(192);
  });
});
