import { BALANCE, withResources } from "@hradby/rules";
import type { CityView, CouncilView, HouseView, LoansView, RegionView, WarView } from "@hradby/shared";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cities, houses } from "../src/db/schema.ts";
import { createCity } from "../src/game/setup.ts";
import { createTestGame, type TestGame, type TestPlayer } from "./fixtures.ts";

let game: TestGame;
let a: TestPlayer;
let b: TestPlayer;
let c: TestPlayer;

beforeEach(async () => {
  game = await createTestGame();
  a = await game.player("Rod Áčko");
  b = await game.player("Rod Béčko");
  c = await game.player("Rod Vydrů");
});

afterEach(async () => {
  await game.close();
});

const get = async <T>(p: TestPlayer, url: string): Promise<T> => (await p.request("GET", url)).json();
const city = (p: TestPlayer) => get<CityView>(p, "/api/city");
const house = (p: TestPlayer) => get<HouseView>(p, "/api/house");
const council = (p: TestPlayer) => get<CouncilView>(p, "/api/council");

async function propose(p: TestPlayer, action: Record<string, unknown>): Promise<string> {
  const response = await p.request("POST", "/api/council/proposals", action);
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  return response.json().id;
}

const vote = (p: TestPlayer, id: string, choice: "yes" | "no") =>
  p.request("POST", `/api/council/proposals/${id}/vote`, { choice });

/** a and b vote to drive `target` out; the vote closes when its time is up. */
async function exile(target: TestPlayer, voters: TestPlayer[] = [a, b]): Promise<string> {
  const [first] = voters;
  if (!first) throw new Error("No voters");
  const id = await propose(first, { type: "exile", houseId: target.house.id });
  for (const v of voters) await vote(v, id, "yes");
  game.clock.advance(BALANCE.council.voteDurationMs);
  await game.catchUp();
  return id;
}

describe("exile", () => {
  it("cannot be proposed against oneself", async () => {
    const response = await c.request("POST", "/api/council/proposals", { type: "exile", houseId: c.house.id });
    expect(response.json()).toEqual({ error: "cannot_exile_self" });
  });

  it("moves the house into a new camp with its men and stores, and it bears a grudge", async () => {
    const before = await house(c);
    const oldPlots = (await city(c)).plots.filter((p) => p.ownerHouseId === c.house.id).map((p) => p.id);
    const id = await exile(c);
    expect((await council(a)).recent.find((p) => p.id === id)?.status).toBe("passed");

    // The old city: plots free again, buildings gone, house gone.
    const old = await city(a);
    expect(old.houses.some((h) => h.id === c.house.id)).toBe(false);
    for (const plotId of oldPlots) expect(old.plots.find((p) => p.id === plotId)?.ownerHouseId).toBeNull();
    expect(old.buildings.some((x) => x.ownerHouseId === c.house.id)).toBe(false);

    // The camp: a city without walls on the site nearest the old one.
    const after = await house(c);
    expect(after.cityId).not.toBe(game.cityId);
    expect(after.retinue).toBe(before.retinue);
    expect(after.resources.wood).toBeGreaterThanOrEqual(BALANCE.house.startingResources.wood);
    expect(after.buildings.map((x) => x.type)).toEqual(["home"]);
    const camp = await city(c);
    expect(camp.name).toBe("Tábor Vydrů");
    expect(camp.camp).toEqual({ from: { id: game.cityId, name: "Testov" }, housesToGrow: BALANCE.camp.housesToGrow });
    expect(camp.fortifications.walls).toBe(BALANCE.camp.wallsLevel);
    expect(camp.npcs).toEqual([]);
    expect(camp.houses.map((h) => h.id)).toEqual([c.house.id]);

    const war = await get<WarView>(c, "/api/war");
    expect(war.grudges).toEqual([{ city: { id: game.cityId, name: "Testov" }, since: expect.any(Number) }]);
    const region = await get<RegionView>(a, "/api/world/region");
    expect(region.cities.find((x) => x.id === camp.id)).toMatchObject({ camp: true, houseCount: 1 });
  });

  it("gathers later exiles of the same city in the same camp", async () => {
    await exile(c);
    const campId = (await house(c)).cityId;
    const d = await game.player("Rod Déčko", game.cityId);
    await exile(d, [a, b]);
    expect((await house(d)).cityId).toBe(campId);
    expect((await city(d)).houses).toHaveLength(2);
  });

  it("fails while the house's men are away", async () => {
    await game.db.update(houses).set({ retinueAway: 2 }).where(eq(houses.id, c.house.id));
    const id = await exile(c);
    const closed = (await council(a)).recent.find((p) => p.id === id);
    expect(closed).toMatchObject({ status: "failed", failure: "house_away" });
    expect((await house(c)).cityId).toBe(game.cityId);
  });

  it("forfeits the exile's debts to its lenders and voids its loans to others", async () => {
    const plotsOf = async (p: TestPlayer) => (await city(p)).plots.filter((x) => x.ownerHouseId === p.house.id && x.kind === "rural");
    const [cPlot] = await plotsOf(c);
    const [aPlot] = await plotsOf(a);
    if (!cPlot || !aPlot) throw new Error("No rural plots");
    for (const [p, silver] of [
      [a, 1000],
      [c, 1000],
    ] as const) {
      const [row] = await game.db.select().from(houses).where(eq(houses.id, p.house.id));
      await game.db
        .update(houses)
        .set({ resources: { ...withResources(row?.resources ?? {}), silver } })
        .where(eq(houses.id, p.house.id));
    }
    // c owes a, and a owes c.
    const owed = (await c.request("POST", "/api/loans", { amount: 100, repay: 120, termDays: 5, plotIds: [cPlot.id] })).json().id;
    await a.request("POST", `/api/loans/${owed}/fund`);
    const lent = (await a.request("POST", "/api/loans", { amount: 100, repay: 120, termDays: 5, plotIds: [aPlot.id] })).json().id;
    await c.request("POST", `/api/loans/${lent}/fund`);

    await exile(c);
    const view = await get<LoansView>(a, "/api/loans");
    expect(view.recent.find((l) => l.id === owed)?.status).toBe("defaulted");
    expect(view.recent.find((l) => l.id === lent)?.status).toBe("void");
    const old = await city(a);
    expect(old.plots.find((p) => p.id === cPlot.id)?.ownerHouseId).toBe(a.house.id);
    expect(old.plots.find((p) => p.id === aPlot.id)?.ownerHouseId).toBe(a.house.id);
  });
});

describe("camps", () => {
  it("stay out of the war", async () => {
    await exile(c);
    const campId = (await house(c)).cityId;
    const other = await createCity(game.db, game.worldId, "Jinov");
    const atCamp = await a.request("POST", "/api/council/proposals", { type: "campaign", targetCityId: campId, gate: "north" });
    expect(atCamp.json()).toEqual({ error: "target_is_camp" });
    const fromCamp = await c.request("POST", "/api/council/proposals", { type: "campaign", targetCityId: other, gate: "north" });
    expect(fromCamp.json()).toEqual({ error: "camp_cannot_campaign" });
  });

  it("raise walls only with enough houses, and grow into cities with gates", async () => {
    await exile(c);
    const campId = (await house(c)).cityId;
    expect((await c.request("POST", "/api/council/proposals", { type: "upgrade_fortification", target: "north" })).json()).toEqual({
      error: "camp_without_walls",
    });
    expect((await c.request("POST", "/api/council/proposals", { type: "upgrade_fortification", target: "walls" })).json()).toEqual({
      error: "camp_too_small",
    });
    const joiners: TestPlayer[] = [];
    for (let i = 0; i < BALANCE.camp.housesToGrow - 1; i++) joiners.push(await game.player(`Rod Příchozí ${i}`, campId));
    await game.db.update(cities).set({ treasury: withResources({ wood: 5000, stone: 5000 }) }).where(eq(cities.id, campId));
    const id = await propose(c, { type: "upgrade_fortification", target: "walls" });
    for (const p of [c, ...joiners]) await vote(p, id, "yes");
    game.clock.advance(BALANCE.fortifications.walls.buildTimeMs);
    await game.catchUp();
    const grown = await city(c);
    expect(grown.camp).toBeNull();
    expect(grown.fortifications.walls).toBe(1);
    expect(Object.values(grown.fortifications.gates)).toEqual([1, 1, 1, 1]);
  });

  it("take in new players only when they choose them", async () => {
    await exile(c);
    const campId = (await house(c)).cityId;
    const newcomer = await game.player("Rod Nováčků");
    expect(newcomer.house.cityId).toBe(game.cityId);
    const chosen = await game.player("Rod Poutníků", campId);
    expect(chosen.house.cityId).toBe(campId);
  });
});
