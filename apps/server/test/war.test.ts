import { BALANCE, withResources, type GateSide } from "@hradby/rules";
import type { CityView, CouncilView, HouseView, RegionView, SiegeView, TreasuryView, WarView } from "@hradby/shared";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cities, grudges, houses, plots } from "../src/db/schema.ts";
import { createCity } from "../src/game/setup.ts";
import { createTestGame, type TestGame, type TestPlayer } from "./fixtures.ts";

const { war: W, time } = BALANCE;
const MARCH = Math.round((BALANCE.world.citySpacing / W.marchLeaguesPerHour) * time.HOUR_MS);

let game: TestGame;
let targetCityId: string;
let a: TestPlayer;
let b: TestPlayer;
let d: TestPlayer;

beforeEach(async () => {
  game = await createTestGame();
  targetCityId = await createCity(game.db, game.worldId, "Lipník");
  a = await game.player("Rod Útočníků");
  b = await game.player("Rod Pomocníků");
  d = await game.player("Rod Obránců", targetCityId);
  // Settlements of fewer houses stay out of the war (M8): fill both cities up with houses that have no men.
  await game.fill(game.cityId, 1);
  await game.fill(targetCityId, BALANCE.war.minHouses - 1);
});

afterEach(async () => {
  await game.close();
});

const get = async <T>(p: TestPlayer, url: string): Promise<T> => (await p.request("GET", url)).json();
const warOf = (p: TestPlayer) => get<WarView>(p, "/api/war");
const houseOf = (p: TestPlayer) => get<HouseView>(p, "/api/house");

async function advance(ms: number) {
  game.clock.advance(ms);
  await game.catchUp();
}

async function setResources(p: TestPlayer, resources: Record<string, number>) {
  const [row] = await game.db.select().from(houses).where(eq(houses.id, p.house.id));
  await game.db
    .update(houses)
    .set({ resources: { ...withResources(row?.resources ?? {}), ...resources } })
    .where(eq(houses.id, p.house.id));
}

async function propose(p: TestPlayer, action: Record<string, unknown>): Promise<string> {
  const response = await p.request("POST", "/api/council/proposals", action);
  expect(response.statusCode, response.body).toBe(200);
  return response.json().id;
}

/** The player votes yes, after the houses without players in its city (fillers) do, so it closes the vote. */
async function vote(p: TestPlayer, id: string) {
  await game.fillersVote(p.house.cityId, id);
  return p.request("POST", `/api/council/proposals/${id}/vote`, { choice: "yes" });
}
const pledge = (p: TestPlayer, campaignId: string, men: number) =>
  p.request("POST", `/api/war/campaigns/${campaignId}/contribution`, { men });

/** A and B vote a campaign through; returns the mustering campaign's id. */
async function launch(gate: GateSide = "north"): Promise<string> {
  const id = await propose(a, { type: "campaign", targetCityId, gate });
  await vote(a, id);
  await vote(b, id);
  const campaign = (await warOf(a)).outgoing[0];
  expect(campaign).toMatchObject({ status: "mustering", target: { id: targetCityId, name: "Lipník" }, gate });
  return campaign?.id ?? "";
}

describe("retinue", () => {
  it("recruits for weapons, dismisses, and sets where the men stand", async () => {
    expect((await a.request("POST", "/api/house/retinue", { action: "recruit", men: 2 })).json()).toEqual({
      error: "not_enough_resources",
    });
    await setResources(a, { weapons: 20 });
    const recruited = await a.request("POST", "/api/house/retinue", { action: "recruit", men: 3 });
    expect(recruited.statusCode).toBe(200);
    const house: HouseView = recruited.json();
    expect(house.retinue).toBe(BALANCE.house.startingRetinue + 3);
    expect(house.workers).toBe(BALANCE.buildings.home.residents - house.retinue);
    expect(house.resources.weapons).toBeCloseTo(20 - 3 * (W.recruitCost.weapons ?? 0));

    const dismissed: HouseView = (await a.request("POST", "/api/house/retinue", { action: "dismiss", men: 5 })).json();
    expect(dismissed.retinue).toBe(BALANCE.house.startingRetinue - 2);

    const defense: HouseView = (await a.request("POST", "/api/house/defense", { post: "fire", sortie: true })).json();
    expect(defense.defense).toEqual({ post: "fire", sortie: true });
    expect((await a.request("POST", "/api/house/defense", { post: "tower", sortie: true })).statusCode).toBe(400);
  });
});

describe("campaigns", () => {
  it("refuses impossible campaigns", async () => {
    const same = await a.request("POST", "/api/council/proposals", { type: "campaign", targetCityId: game.cityId, gate: "north" });
    expect(same.json()).toEqual({ error: "same_city" });
    await game.db.update(cities).set({ overlordCityId: game.cityId }).where(eq(cities.id, targetCityId));
    const vassal = await a.request("POST", "/api/council/proposals", { type: "campaign", targetCityId, gate: "north" });
    expect(vassal.json()).toEqual({ error: "target_is_vassal" });
  });

  it("allows one campaign at a time and caps pledges by the men at home", async () => {
    const campaignId = await launch();
    expect((await a.request("POST", "/api/council/proposals", { type: "campaign", targetCityId, gate: "east" })).json()).toEqual({
      error: "campaign_active",
    });
    expect((await pledge(a, campaignId, 99)).json()).toEqual({ error: "not_enough_men" });
    expect((await pledge(d, campaignId, 1)).statusCode).toBe(404);
    expect((await pledge(a, campaignId, 3)).statusCode).toBe(200);
    expect((await warOf(b)).outgoing[0]).toMatchObject({ men: 3, myMen: 0 });
    expect((await warOf(a)).outgoing[0]).toMatchObject({ men: 3, myMen: 3 });

    // The target cannot see the army before it sets out.
    expect((await warOf(d)).incoming).toEqual([]);
    await advance(W.musterDurationMs);
    expect((await pledge(a, campaignId, 1)).json()).toEqual({ error: "campaign_closed" });
    const marching = (await warOf(d)).incoming[0];
    expect(marching).toMatchObject({ status: "marching", men: 3, arrivesAt: game.clock.now() + MARCH });
    expect(await houseOf(a)).toMatchObject({ retinue: BALANCE.house.startingRetinue - 3, away: 3 });
  });

  it("disbands when nobody pledges", async () => {
    await launch();
    await advance(W.musterDurationMs);
    expect((await warOf(a)).outgoing).toEqual([]);
    expect((await warOf(d)).incoming).toEqual([]);
  });
});

describe("sieges", () => {
  /** Gives D a field on a rural plot and returns the gate it lies at. */
  async function fieldOfDefender(): Promise<{ gate: GateSide; plotId: string }> {
    const [plot] = await game.db
      .select()
      .from(plots)
      .where(and(eq(plots.ownerHouseId, d.house.id), eq(plots.kind, "rural")));
    if (!plot) throw new Error("D has no rural plot");
    await d.request("POST", "/api/house/build", { plotId: plot.id, type: "field" });
    await advance(BALANCE.buildings.field.buildTimeMs);
    return { gate: plot.gate as GateSide, plotId: plot.id };
  }

  it("runs from the vote to the siege, vassalage, loot and tribute", async () => {
    const { gate, plotId } = await fieldOfDefender();
    for (const p of [a, b]) {
      await setResources(p, { weapons: 100 });
      await p.request("POST", "/api/house/retinue", { action: "recruit", men: 8 });
    }
    await game.db.update(cities).set({ treasury: withResources({ wood: 1000 }) }).where(eq(cities.id, targetCityId));

    const campaignId = await launch(gate);
    await pledge(a, campaignId, 12);
    await pledge(b, campaignId, 6);
    await advance(W.musterDurationMs);
    await d.request("POST", "/api/house/defense", { post: "gate", sortie: false });
    expect((await warOf(d)).incoming[0]?.defense).toMatchObject({ gate: BALANCE.house.startingRetinue, wall: 0 });

    // Arrival: the target is under siege and its votes are short.
    await advance(MARCH);
    expect((await get<CityView>(d, "/api/city")).state).toBe("siege");
    expect((await get<CityView>(a, "/api/city")).state).toBe("peace");
    await propose(d, { type: "set_tax", rate: 0.2 });
    const council = await get<CouncilView>(d, "/api/council");
    expect(council.open[0]?.closesAt).toBe(game.clock.now() + BALANCE.council.siegeVoteDurationMs);

    // The assault: 18 men against 4 at the gate.
    await advance(W.siegeDurationMs);
    const after = await warOf(d);
    expect(after.incoming).toEqual([]);
    expect(after.overlord).toMatchObject({ id: game.cityId });
    const record = after.history[0];
    expect(record).toMatchObject({ id: campaignId, outcome: "victory", hasLog: true });
    expect(record?.loot?.wood).toBe(Math.floor(1000 * W.lootShare));
    expect((await get<CityView>(d, "/api/city")).state).toBe("peace");
    expect((await get<CityView>(d, "/api/city")).overlord).toMatchObject({ id: game.cityId });
    expect((await warOf(a)).vassals.map((v) => v.id)).toEqual([targetCityId]);
    // The rural field at that gate was ravaged first.
    expect((await get<CityView>(d, "/api/city")).buildings.some((x) => x.plotId === plotId)).toBe(false);

    // Both sides can replay the siege.
    for (const p of [a, d]) {
      const siege = await get<SiegeView>(p, `/api/war/sieges/${campaignId}`);
      expect(siege.winner).toBe("attackers");
      expect(siege.city.id).toBe(targetCityId);
      expect(siege.log.rounds[0]?.phase).toBe("ravage");
    }

    // The army comes home with the survivors and the loot, split by men sent.
    await advance(MARCH);
    const [houseA, houseB] = [await houseOf(a), await houseOf(b)];
    expect(houseA.away).toBe(0);
    expect(houseA.retinue + houseB.retinue).toBeLessThanOrEqual(BALANCE.house.startingRetinue * 2 + 16);
    expect(houseA.retinue).toBeGreaterThanOrEqual(BALANCE.house.startingRetinue + 8 - 12);
    const lootA = houseA.resources.wood - BALANCE.house.startingResources.wood;
    const lootB = houseB.resources.wood - BALANCE.house.startingResources.wood;
    expect(lootA + lootB).toBeCloseTo(Math.floor(1000 * W.lootShare));
    expect(lootA).toBeCloseTo(2 * lootB, 0);
    expect((await warOf(a)).outgoing).toEqual([]);

    // A day after the conquest the vassal pays tribute.
    const before: TreasuryView = await get(a, "/api/treasury");
    const vassalBefore: TreasuryView = await get(d, "/api/treasury");
    const conquest = after.overlord?.since ?? 0;
    await advance(conquest + W.tributeIntervalMs - game.clock.now());
    const paid: TreasuryView = await get(a, "/api/treasury");
    const expected = Math.floor(vassalBefore.resources.wood * W.tributeShare);
    expect(paid.resources.wood - before.resources.wood).toBeCloseTo(expected, 0);
  });

  it("a well defended city holds and the attackers return with their survivors", async () => {
    await game.db.update(houses).set({ retinue: 12 }).where(eq(houses.id, d.house.id));
    await game.db.update(cities).set({ wallsLevel: 5 }).where(eq(cities.id, targetCityId));
    const campaignId = await launch();
    await pledge(a, campaignId, 1);
    await advance(W.musterDurationMs + MARCH + W.siegeDurationMs);

    const record = (await warOf(a)).outgoing[0];
    expect(record).toMatchObject({ status: "returning", outcome: "defeat", loot: null });
    expect((await warOf(d)).overlord).toBeNull();
    const siege = await get<SiegeView>(d, `/api/war/sieges/${campaignId}`);
    expect(siege.winner).toBe("defenders");

    await advance(MARCH);
    const house = await houseOf(a);
    expect(house.away).toBe(0);
    expect(house.retinue).toBe(BALANCE.house.startingRetinue - 1);
  });

  it("a besieged city cannot be besieged again for a while, even after holding", async () => {
    await game.db.update(houses).set({ retinue: 12 }).where(eq(houses.id, d.house.id));
    await game.db.update(cities).set({ wallsLevel: 5 }).where(eq(cities.id, targetCityId));
    const campaignId = await launch();
    await pledge(a, campaignId, 1);
    await advance(W.musterDurationMs + MARCH + W.siegeDurationMs + MARCH);
    const siegeAt = (await get<SiegeView>(d, `/api/war/sieges/${campaignId}`)).campaign.assaultAt ?? 0;

    const again = { type: "campaign", targetCityId, gate: "north" };
    expect((await a.request("POST", "/api/council/proposals", again)).json()).toEqual({ error: "target_protected" });
    const region = await get<RegionView>(a, "/api/world/region");
    expect(region.cities.find((c) => c.id === targetCityId)?.protectedUntil).toBe(
      siegeAt + BALANCE.world.siegeProtectionMs,
    );

    await advance(siegeAt + BALANCE.world.siegeProtectionMs - game.clock.now());
    expect((await a.request("POST", "/api/council/proposals", again)).statusCode).toBe(200);
  });

  it("accepting peace ends the siege without a battle", async () => {
    const campaignId = await launch();
    await pledge(a, campaignId, 4);
    await advance(W.musterDurationMs + MARCH);
    const peace = await propose(d, { type: "accept_peace", campaignId });
    expect((await vote(d, peace)).json()).toEqual({ resolved: true });
    await game.catchUp();

    const view = await warOf(d);
    expect(view.overlord).toMatchObject({ id: game.cityId });
    expect(view.history[0]).toMatchObject({ outcome: "peace", hasLog: false });
    expect((await get<CityView>(d, "/api/city")).state).toBe("peace");
    expect((await houseOf(d)).retinue).toBe(BALANCE.house.startingRetinue);

    // The assault that was due later finds no siege; the army comes home whole.
    await advance(W.siegeDurationMs + MARCH);
    expect(await houseOf(a)).toMatchObject({ retinue: BALANCE.house.startingRetinue, away: 0 });
    expect((await d.request("POST", "/api/council/proposals", { type: "accept_peace", campaignId })).json()).toEqual({
      error: "no_siege",
    });
  });

  it("an exile who marches against the city that drove it out is avenged when it gives in", async () => {
    await game.db
      .insert(grudges)
      .values({ worldId: game.worldId, houseId: a.house.id, cityId: targetCityId, since: new Date(game.clock.now()) });
    expect((await warOf(a)).grudges).toEqual([{ city: { id: targetCityId, name: "Lipník" }, since: game.clock.now() }]);
    expect((await warOf(a)).grudgeBonus).toBe(BALANCE.exile.grudgeBonus);
    const campaignId = await launch();
    await pledge(a, campaignId, 2);
    await advance(W.musterDurationMs + MARCH);
    const peace = await propose(d, { type: "accept_peace", campaignId });
    await vote(d, peace);
    await game.catchUp();
    expect((await warOf(a)).grudges).toEqual([]);
  });

  it("a vassal that defeats its overlord is free again", async () => {
    await game.db.update(cities).set({ overlordCityId: game.cityId, vassalSince: new Date(game.clock.now()) }).where(eq(cities.id, targetCityId));
    // Nobody in the overlord's city is at home to defend it.
    await game.db.update(houses).set({ retinue: 0 }).where(eq(houses.cityId, game.cityId));
    const revolt = await propose(d, { type: "campaign", targetCityId: game.cityId, gate: "south" });
    await vote(d, revolt);
    const campaign = (await warOf(d)).outgoing[0];
    await pledge(d, campaign?.id ?? "", 4);
    await advance(W.musterDurationMs + MARCH + W.siegeDurationMs);

    expect((await warOf(d)).outgoing[0]).toMatchObject({ outcome: "victory" });
    expect((await warOf(d)).overlord).toBeNull();
    expect((await warOf(a)).overlord).toBeNull();
    expect((await warOf(a)).vassals).toEqual([]);
  });
});

describe("joining", () => {
  it("lists the world's cities and joins the chosen one", async () => {
    const list = await get<{ id: string; houseCount: number }[]>(a, "/api/world/cities");
    expect(list.map((c) => c.id)).toEqual([game.cityId, targetCityId]);
    expect(list.map((c) => c.houseCount)).toEqual([3, BALANCE.war.minHouses]);
    const e = await game.player("Rod Nových", targetCityId);
    expect(e.house.cityId).toBe(targetCityId);
  });
});
