import { BALANCE, emptyResources, generateCityLayout, pickStartingPlots, withResources } from "@hradby/rules";
import type { CityView, CouncilView, HouseView, TreasuryView } from "@hradby/shared";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildings, cities } from "../src/db/schema.ts";
import { createTestGame, type TestGame, type TestPlayer } from "./fixtures.ts";

let game: TestGame;
let a: TestPlayer;
let b: TestPlayer;
let c: TestPlayer;

beforeEach(async () => {
  game = await createTestGame();
  a = await game.player("Rod Áčko");
  b = await game.player("Rod Béčko");
  c = await game.player("Rod Céčko");
});

afterEach(async () => {
  await game.close();
});

const council = async (p: TestPlayer): Promise<CouncilView> => (await p.request("GET", "/api/council")).json();
const city = async (p: TestPlayer): Promise<CityView> => (await p.request("GET", "/api/city")).json();
const treasury = async (p: TestPlayer): Promise<TreasuryView> => (await p.request("GET", "/api/treasury")).json();

async function propose(p: TestPlayer, action: Record<string, unknown>): Promise<string> {
  const response = await p.request("POST", "/api/council/proposals", action);
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  return response.json().id;
}

const vote = (p: TestPlayer, id: string, choice: "yes" | "no") =>
  p.request("POST", `/api/council/proposals/${id}/vote`, { choice });

async function freeCityPlot(): Promise<string> {
  const view = await city(a);
  const used = new Set(view.buildings.map((x) => x.plotId));
  const plot = view.plots.find((p) => p.ownerHouseId === null && p.kind === "city" && !used.has(p.id));
  if (!plot) throw new Error("No free plot");
  return plot.id;
}

async function fillTreasury(resources: Record<string, number>) {
  await game.db.update(cities).set({ treasury: withResources(resources) }).where(eq(cities.id, game.cityId));
}

describe("voting", () => {
  it("passes a tax change when the majority says yes at the close", async () => {
    const id = await propose(a, { type: "set_tax", rate: 0.25 });
    await vote(a, id, "yes");
    await vote(b, id, "yes");

    // Votes weigh by influence; the three houses own the same, so each weighs a third.
    const open = await council(c);
    const one = open.myInfluence;
    expect(open.voting).toBe(3 * one);
    expect(open.open[0]).toMatchObject({ id, yes: 2 * one, no: 0, myVote: null, status: "open" });
    expect(open.quorum).toBe(Math.ceil(3 * one * BALANCE.influence.quorumShare));

    game.clock.advance(BALANCE.council.voteDurationMs);
    const closed = await council(c);
    expect(closed.open).toEqual([]);
    expect(closed.recent[0]).toMatchObject({ id, status: "passed", yes: 2 * one, no: 0 });
    expect((await treasury(a)).taxRate).toBe(0.25);
    expect(((await a.request("GET", "/api/house")).json() as HouseView).taxRate).toBe(0.25);
  });

  it("rejects on a tie and without any votes", async () => {
    const tie = await propose(a, { type: "set_tax", rate: 0.3 });
    await vote(a, tie, "yes");
    await vote(b, tie, "no");
    const silent = await propose(b, { type: "set_tax", rate: 0.05 });

    game.clock.advance(BALANCE.council.voteDurationMs);
    const view = await council(a);
    expect(view.recent.find((p) => p.id === tie)?.status).toBe("rejected");
    expect(view.recent.find((p) => p.id === silent)?.status).toBe("rejected");
    expect((await treasury(a)).taxRate).toBe(BALANCE.treasury.defaultTaxRate);
  });

  it("closes early once every house has voted, and lets a house change its vote before that", async () => {
    const id = await propose(a, { type: "set_tax", rate: 0.2 });
    await vote(a, id, "no");
    await vote(a, id, "yes");
    await vote(b, id, "yes");
    expect((await council(a)).open).toHaveLength(1);

    const last = await vote(c, id, "no");
    expect(last.json()).toEqual({ resolved: true });
    const one = (await council(a)).myInfluence;
    expect((await council(a)).recent[0]).toMatchObject({ id, status: "passed", yes: 2 * one, no: one });
    expect((await vote(a, id, "no")).json()).toEqual({ error: "proposal_closed" });
  });

  it("refuses invalid proposals and too many open ones", async () => {
    expect((await a.request("POST", "/api/council/proposals", { type: "set_tax", rate: 0.125 })).json()).toEqual({
      error: "invalid_tax_rate",
    });
    expect((await a.request("POST", "/api/council/proposals", { type: "launch_rockets" })).statusCode).toBe(400);
    for (let i = 0; i < BALANCE.council.maxOpenProposalsPerHouse; i++) await propose(a, { type: "set_tax", rate: 0.1 });
    expect((await a.request("POST", "/api/council/proposals", { type: "set_tax", rate: 0.1 })).json()).toEqual({
      error: "too_many_proposals",
    });
  });
});

describe("carrying out", () => {
  it("builds a shared building paid from the treasury", async () => {
    const plotId = await freeCityPlot();
    await fillTreasury({ wood: 1000, stone: 1000 });
    const id = await propose(a, { type: "build_shared", buildingType: "granary", plotId });
    const listed = (await council(a)).open[0];
    expect(listed?.cost?.wood).toBe(BALANCE.sharedBuildings.granary.cost.wood);

    for (const p of [a, b, c]) await vote(p, id, "yes");
    expect((await council(a)).recent[0]?.status).toBe("passed");
    const t = await treasury(a);
    expect(t.resources.wood).toBeCloseTo(1000 - BALANCE.sharedBuildings.granary.cost.wood);

    const building = (await city(a)).buildings.find((x) => x.plotId === plotId);
    expect(building).toMatchObject({ type: "granary", ownerHouseId: null, status: "constructing", level: 0 });

    game.clock.advance(BALANCE.sharedBuildings.granary.buildTimeMs);
    expect((await city(a)).buildings.find((x) => x.plotId === plotId)).toMatchObject({ status: "active", level: 1 });
  });

  it("fails a passed proposal the treasury cannot pay and spends nothing", async () => {
    await fillTreasury({ wood: 10 });
    const id = await propose(a, { type: "upgrade_fortification", target: "walls" });
    for (const p of [a, b, c]) await vote(p, id, "yes");

    expect((await council(a)).recent[0]).toMatchObject({ status: "failed", failure: "treasury_short" });
    expect((await treasury(a)).resources.wood).toBeCloseTo(10);
    expect((await city(a)).fortifications.walls).toBe(BALANCE.fortifications.startLevel);
  });

  it("starts without walls: a palisade brings its wooden gates, and gates rise on their own only after it", async () => {
    const view = await city(a);
    expect(view.fortifications.walls).toBe(0);
    expect(Object.values(view.fortifications.gates)).toEqual([0, 0, 0, 0]);
    const early = await a.request("POST", "/api/council/proposals", { type: "upgrade_fortification", target: "north" });
    expect(early.json()).toEqual({ error: "no_walls" });

    await fillTreasury({ wood: 5000 });
    const id = await propose(a, { type: "upgrade_fortification", target: "walls" });
    for (const p of [a, b, c]) await vote(p, id, "yes");
    expect((await treasury(a)).resources.wood).toBeCloseTo(5000 - (BALANCE.fortifications.palisade.cost.wood ?? 0));
    game.clock.advance(BALANCE.fortifications.palisade.buildTimeMs);
    const after = await city(a);
    expect(after.fortifications.walls).toBe(1);
    expect(Object.values(after.fortifications.gates)).toEqual([1, 1, 1, 1]);
  });

  it("raises a gate after the work is done", async () => {
    await fillTreasury({ wood: 5000, stone: 5000, iron: 500 });
    await game.db
      .update(cities)
      .set({ wallsLevel: 1, gateLevels: { north: 1, east: 1, south: 1, west: 1 } })
      .where(eq(cities.id, game.cityId));
    const id = await propose(b, { type: "upgrade_fortification", target: "east" });
    for (const p of [a, b, c]) await vote(p, id, "yes");
    expect((await city(a)).fortifications.work).toMatchObject({ target: "east" });

    // Only one shared construction at a time.
    const second = await propose(c, { type: "upgrade_fortification", target: "walls" });
    for (const p of [a, b, c]) await vote(p, second, "yes");
    expect((await council(a)).recent.find((p) => p.id === second)).toMatchObject({ status: "failed", failure: "no_shared_slot" });

    game.clock.advance(BALANCE.fortifications.gate.buildTimeMs);
    const after = await city(a);
    expect(after.fortifications.gates.east).toBe(2);
    expect(after.fortifications.work).toBeNull();
  });

  it("grants a free plot and treasury goods to a house", async () => {
    const plotId = await freeCityPlot();
    await fillTreasury({ grain: 100 });
    const plot = await propose(a, { type: "grant_plot", plotId, houseId: c.house.id });
    const goods = await propose(b, { type: "grant_resources", houseId: c.house.id, resources: { grain: 40 } });
    for (const p of [a, b, c]) {
      await vote(p, plot, "yes");
      await vote(p, goods, "yes");
    }
    expect((await city(a)).plots.find((p) => p.id === plotId)?.ownerHouseId).toBe(c.house.id);
    const house: HouseView = (await c.request("GET", "/api/house")).json();
    expect(house.resources.grain).toBeCloseTo(BALANCE.house.startingResources.grain + 40);
    expect((await treasury(a)).resources.grain).toBeCloseTo(60);
  });

  it("never gives a new house a plot that holds a shared building", async () => {
    // The fourth house goes to district 3; put a shared building on the plot it would get first.
    const view = await city(a);
    const taken = new Set(
      view.plots.filter((p) => p.ownerHouseId !== null || p.npcHouseId).map((p) => `${p.x},${p.y}`),
    );
    const [first] = pickStartingPlots(generateCityLayout(), 3, taken);
    const plot = view.plots.find((p) => p.x === first?.x && p.y === first?.y);
    if (!plot) throw new Error("No starting plot");
    await game.db.insert(buildings).values({
      id: crypto.randomUUID(),
      worldId: game.worldId,
      cityId: game.cityId,
      houseId: null,
      plotId: plot.id,
      type: "granary",
      level: 1,
      status: "active",
      workOrder: 0,
    });

    const d = await game.player("Rod Déčko");
    const after = await city(d);
    expect(after.plots.find((p) => p.id === plot.id)?.ownerHouseId).toBeNull();
    expect(after.plots.filter((p) => p.ownerHouseId === d.house.id)).toHaveLength(
      BALANCE.house.startingCityPlots + BALANCE.house.startingRuralPlots,
    );
  });

  it("collects all houses' tax into the treasury before spending it", async () => {
    // Give house A a producing field, let tax accrue, then spend exactly what was collected.
    const view = await city(a);
    const rural = view.plots.find((p) => p.ownerHouseId === a.house.id && p.kind === "rural");
    await a.request("POST", "/api/house/build", { plotId: rural?.id, type: "field" });
    game.clock.advance(BALANCE.buildings.field.buildTimeMs + 10 * BALANCE.time.HOUR_MS);
    const before = await treasury(a);
    expect(before.resources.grain).toBeGreaterThan(40);

    const id = await propose(a, { type: "grant_resources", houseId: b.house.id, resources: { grain: 40 } });
    for (const p of [a, b, c]) await vote(p, id, "yes");
    expect((await council(a)).recent[0]?.status).toBe("passed");
    const [stored] = await game.db.select().from(cities).where(eq(cities.id, game.cityId));
    expect(withResources(stored?.treasury ?? emptyResources()).grain).toBeCloseTo(before.resources.grain - 40);
  });
});
