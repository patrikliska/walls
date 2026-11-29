import { BALANCE, withResources } from "@hradby/rules";
import type { CityView, CouncilView, HouseView, InfluenceView, TreasuryView } from "@hradby/shared";
import { and, eq, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildings, cities, houses, plots } from "../src/db/schema.ts";
import { startSeason } from "../src/game/setup.ts";
import { createTestGame, type TestGame, type TestPlayer } from "./fixtures.ts";

const { shares: S, time } = BALANCE;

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

const get = async <T>(p: TestPlayer, url: string): Promise<T> => (await p.request("GET", url)).json();
const influence = (p: TestPlayer) => get<InfluenceView>(p, "/api/influence");
const silverOf = async (p: TestPlayer) => (await get<HouseView>(p, "/api/house")).resources.silver;

async function setSilver(p: TestPlayer, silver: number) {
  const [row] = await game.db.select().from(houses).where(eq(houses.id, p.house.id));
  await game.db
    .update(houses)
    .set({ resources: { ...withResources(row?.resources ?? {}), silver }, settledAt: new Date(game.clock.now()) })
    .where(eq(houses.id, p.house.id));
}

/** Puts a shared building of `type` at `level` on a free city plot. */
async function shared(type: "market" | "town_hall", level = 1) {
  const free = await game.db
    .select()
    .from(plots)
    .where(and(eq(plots.cityId, game.cityId), eq(plots.kind, "city"), isNull(plots.ownerHouseId), isNull(plots.npcHouseId)));
  const taken = new Set((await game.db.select({ plotId: buildings.plotId }).from(buildings)).map((x) => x.plotId));
  const plot = free.find((p) => !taken.has(p.id));
  if (!plot) throw new Error("No free plot");
  await game.db.insert(buildings).values({
    id: randomUUID(),
    worldId: game.worldId,
    cityId: game.cityId,
    plotId: plot.id,
    type,
    level,
    status: "active",
    workOrder: 0,
  });
}

const buy = (p: TestPlayer, npcHouseId: string, count: number) => p.request("POST", "/api/shares/buy", { npcHouseId, count });

describe("NPC houses", () => {
  it("own the plots nearest the square and weigh in the city's influence", async () => {
    const view = await influence(a);
    expect(view.npcs).toHaveLength(BALANCE.npc.housesPerCity);
    const city = await get<CityView>(a, "/api/city");
    expect(city.npcs.map((n) => n.id).toSorted()).toEqual(view.npcs.map((n) => n.id).toSorted());
    expect(city.plots.filter((p) => p.npcHouseId)).toHaveLength(BALANCE.npc.housesPerCity * BALANCE.npc.estate.length);
    // NPC buildings are neither the houses' nor shared.
    expect(city.buildings.filter((x) => x.npcHouseId).every((x) => x.ownerHouseId === null)).toBe(true);
    // The three houses own the same; the NPC houses outweigh them.
    expect(view.houses.map((h) => h.influence)).toEqual([view.me.influence, view.me.influence, view.me.influence]);
    expect(view.total).toBeGreaterThan(view.voting * 2);
    expect(view.me.declare).toBe("no_town_hall");
  });
});

describe("shares", () => {
  it("need a market, cost more as players hold more, pay the fee to the treasury and pay dividends", async () => {
    const npc = (await influence(a)).npcs[0];
    if (!npc) throw new Error("No NPC house");
    expect((await buy(a, npc.id, 1)).json()).toEqual({ error: "no_market" });

    await shared("market");
    await setSilver(a, 10_000);
    const before = await influence(a);
    const price = before.npcs[0]?.buyPrice ?? 0;
    expect((await buy(a, npc.id, 3)).json()).toEqual({ takenOver: false });
    const after = await influence(a);
    expect(after.npcs[0]).toMatchObject({ held: 3, mine: 3, canBuyToday: S.maxPerDay - 3 });
    expect(after.npcs[0]?.buyPrice).toBeGreaterThan(price);
    expect(after.me.influence).toBeGreaterThan(before.me.influence);
    const spent = 10_000 - (await silverOf(a));
    expect(spent).toBeGreaterThanOrEqual(3 * price - 3);
    expect((await get<TreasuryView>(a, "/api/treasury")).resources.silver).toBeGreaterThan(0);

    // Dividends: silver every game hour, as income of the house.
    const held = await silverOf(a);
    game.clock.advance(10 * time.HOUR_MS);
    expect(await silverOf(a)).toBeCloseTo(held + 10 * 3 * (after.npcs[0]?.dividendPerShare ?? 0), 3);

    // No more than the daily cap.
    expect((await buy(a, npc.id, S.maxPerDay)).json()).toEqual({ error: "daily_share_limit" });
    game.clock.advance(time.DAY_MS);
    expect((await buy(a, npc.id, S.maxPerDay)).statusCode).toBe(200);
  });

  it("sell back to the NPC house, and trade between houses through offers", async () => {
    await shared("market");
    await setSilver(a, 10_000);
    await setSilver(b, 10_000);
    const npc = (await influence(a)).npcs[0];
    if (!npc) throw new Error("No NPC house");
    await buy(a, npc.id, 6);

    const sold = await a.request("POST", "/api/shares/sell", { npcHouseId: npc.id, count: 2 });
    expect(sold.json().silver).toBeGreaterThan(0);
    expect((await a.request("POST", "/api/shares/sell", { npcHouseId: npc.id, count: 9 })).json()).toEqual({
      error: "not_enough_shares",
    });

    const offer = (await a.request("POST", "/api/shares/offers", { npcHouseId: npc.id, count: 3, price: 50 })).json();
    expect((await influence(a)).npcs[0]).toMatchObject({ mine: 1, held: 4 });
    expect((await a.request("POST", `/api/shares/offers/${offer.id}/accept`, { count: 1 })).json()).toEqual({
      error: "own_offer",
    });
    const silverA = await silverOf(a);
    expect((await b.request("POST", `/api/shares/offers/${offer.id}/accept`, { count: 2 })).json()).toEqual({
      takenOver: false,
    });
    expect(10_000 - (await silverOf(b))).toBe(100);
    const fee = (await influence(a)).fee ?? 0;
    expect((await silverOf(a)) - silverA).toBeCloseTo(100 - Math.ceil(100 * fee), 3);
    expect((await influence(b)).npcs[0]).toMatchObject({ mine: 2, held: 4 });

    // The last offered share goes back to A when the offer is withdrawn.
    expect((await a.request("DELETE", `/api/shares/offers/${offer.id}`)).statusCode).toBe(200);
    expect((await influence(a)).npcs[0]).toMatchObject({ mine: 2, held: 4 });
    expect((await influence(a)).offers).toEqual([]);
  });

  it("taken over, an NPC house's estate becomes the taker's and the other holders are paid out", async () => {
    await shared("market");
    await setSilver(a, 1_000_000);
    await setSilver(b, 10_000);
    const npc = (await influence(a)).npcs[0];
    if (!npc) throw new Error("No NPC house");
    await buy(b, npc.id, 4);
    const silverB = await silverOf(b);

    for (let day = 0; day < 5; day++) {
      expect((await buy(a, npc.id, S.maxPerDay)).json()).toEqual({ takenOver: false });
      game.clock.advance(time.DAY_MS);
    }
    expect((await buy(a, npc.id, 1)).json()).toEqual({ takenOver: true });

    const view = await influence(a);
    expect(view.npcs.map((n) => n.id)).not.toContain(npc.id);
    const city = await get<CityView>(a, "/api/city");
    const estate = city.buildings.filter((x) => x.ownerHouseId === a.house.id && x.type !== "home" && x.type !== "field");
    expect(estate.length).toBeGreaterThanOrEqual(BALANCE.npc.estate.length - 1);
    expect(city.plots.filter((p) => p.ownerHouseId === a.house.id).length).toBeGreaterThan(
      BALANCE.house.startingCityPlots + BALANCE.house.startingRuralPlots,
    );
    // B's four shares were bought out at the base price.
    expect(await silverOf(b)).toBeGreaterThan(silverB);
  });
});

describe("the lord", () => {
  /** Gives a house `count` armories at level 5 on free plots: property that weighs. */
  async function armories(p: TestPlayer, count: number) {
    const free = await game.db
      .select()
      .from(plots)
      .where(and(eq(plots.cityId, game.cityId), eq(plots.kind, "city"), isNull(plots.ownerHouseId), isNull(plots.npcHouseId)));
    const taken = new Set((await game.db.select({ plotId: buildings.plotId }).from(buildings)).map((x) => x.plotId));
    for (const plot of free.filter((x) => !taken.has(x.id)).slice(0, count)) {
      await game.db.update(plots).set({ ownerHouseId: p.house.id }).where(eq(plots.id, plot.id));
      await game.db.insert(buildings).values({
        id: randomUUID(),
        worldId: game.worldId,
        cityId: game.cityId,
        houseId: p.house.id,
        plotId: plot.id,
        type: "armory",
        level: 5,
        status: "active",
        workOrder: 9,
      });
    }
  }

  it("rules alone once declared, until the opposition deposes them", async () => {
    // A holds well over half; B and C together close to 30 % of the whole city.
    await armories(a, 4);
    expect((await a.request("POST", "/api/lord")).json()).toEqual({ error: "no_town_hall" });
    await shared("town_hall");
    expect((await b.request("POST", "/api/lord")).json()).toEqual({ error: "not_enough_influence" });
    expect((await influence(a)).me.share).toBeGreaterThan(BALANCE.lord.threshold);
    expect((await a.request("POST", "/api/lord")).statusCode).toBe(200);
    expect((await influence(b)).lord).toMatchObject({ id: a.house.id, conspiracyBar: BALANCE.lord.conspiracy.start });

    // Only the lord's vote counts: B and C cannot pass a tax, and A's yes passes it at once.
    const tax = (await b.request("POST", "/api/council/proposals", { type: "set_tax", rate: 0.3 })).json().id;
    await b.request("POST", `/api/council/proposals/${tax}/vote`, { choice: "yes" });
    await c.request("POST", `/api/council/proposals/${tax}/vote`, { choice: "yes" });
    expect((await get<CouncilView>(a, "/api/council")).open).toHaveLength(1);
    expect((await a.request("POST", `/api/council/proposals/${tax}/vote`, { choice: "yes" })).json()).toEqual({
      resolved: true,
    });
    expect((await get<TreasuryView>(a, "/api/treasury")).taxRate).toBe(0.3);

    await armories(b, 1);
    await armories(c, 1);
    expect((await influence(a)).lord?.id).toBe(a.house.id);

    // The lord cannot vote on deposing itself; a fresh lord is safe from the opposition.
    expect((await a.request("POST", "/api/council/proposals", { type: "depose_lord" })).json()).toEqual({
      error: "lord_cannot_depose",
    });
    const depose = async () => {
      const id = (await b.request("POST", "/api/council/proposals", { type: "depose_lord" })).json().id;
      await b.request("POST", `/api/council/proposals/${id}/vote`, { choice: "yes" });
      return (await c.request("POST", `/api/council/proposals/${id}/vote`, { choice: "yes" })).json();
    };
    expect(await depose()).toEqual({ resolved: true });
    expect((await influence(b)).lord?.id).toBe(a.house.id);

    // Within days, unrest lowers the bar under what B and C hold together (and the NPC houses have not grown yet).
    const opposition = (await influence(b)).houses.filter((h) => h.id !== a.house.id).reduce((t, h) => t + h.share, 0);
    const { start, perDay } = BALANCE.lord.conspiracy;
    const days = Math.ceil((start - opposition) / perDay);
    expect(days).toBeLessThan(BALANCE.npc.growthMs / time.DAY_MS);
    game.clock.advance(days * time.DAY_MS);
    expect(await depose()).toEqual({ resolved: true });
    expect((await influence(b)).lord).toBeNull();
    expect((await influence(a)).me.declare).toBe("lord_cooldown");
  });

  it("makes the lord's city pay the upkeep twice over", async () => {
    await armories(a, 4);
    await shared("town_hall");
    expect((await a.request("POST", "/api/lord")).statusCode).toBe(200);
    await startSeason(game.db, game.worldId, game.clock.now());
    await game.db.update(cities).set({ treasury: withResources({ wood: 1000 }) }).where(eq(cities.id, game.cityId));
    game.clock.advance(BALANCE.treasury.upkeepIntervalMs);
    await game.catchUp();
    const once = 1000 - Math.floor(1000 * BALANCE.treasury.upkeepShare);
    const twice = once - Math.floor(once * BALANCE.treasury.upkeepShare);
    expect((await get<TreasuryView>(a, "/api/treasury")).resources.wood).toBe(twice);
  });
});
