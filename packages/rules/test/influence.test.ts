import { describe, expect, it } from "vitest";
import {
  BALANCE,
  buildingValue,
  buyOut,
  buyShares,
  canDeclareLord,
  cityInfluence,
  computeFlows,
  conspiracyPasses,
  dividendRate,
  generateCityLayout,
  influenceShare,
  lordRules,
  marketFee,
  npcEstateValue,
  npcEstates,
  propertyValue,
  sellShares,
  settle,
  sharePrice,
  valueOf,
  voteDurationAt,
  weightedTally,
} from "../src/index.ts";
import { HOUR, house } from "./helpers.ts";

const { shares: S } = BALANCE;

describe("property", () => {
  it("values buildings by what all their levels cost, and plots by their kind", () => {
    const one = valueOf(BALANCE.buildings.home.cost);
    expect(buildingValue("home", 1)).toBe(one);
    expect(buildingValue("home", 2)).toBe(one + one * BALANCE.levels.costGrowth);
    expect(propertyValue({ plots: ["city", "rural"], buildings: [{ type: "home", level: 1 }] })).toBe(
      BALANCE.influence.plotValue.city + BALANCE.influence.plotValue.rural + one,
    );
  });
});

describe("influence", () => {
  const influence = cityInfluence({
    houses: [
      { id: "a", property: 1000, shares: new Map([["npc", 50]]) },
      { id: "b", property: 500, shares: new Map() },
    ],
    npcs: [{ id: "npc", property: 2000 }],
  });

  it("adds a house's part of the NPC houses it holds shares in", () => {
    expect(influence.houses.get("a")).toBe(1000 + 1000);
    expect(influence.npcs.get("npc")).toBe(1000);
    expect(influence.voting).toBe(2500);
    expect(influence.total).toBe(3500);
    expect(influenceShare(influence, "a")).toBeCloseTo(2000 / 3500);
  });

  it("weighs votes by influence, with a quorum of the voters' influence", () => {
    expect(weightedTally([{ houseId: "b", choice: "yes" }, { houseId: "a", choice: "no" }], influence)).toMatchObject({
      yes: 500,
      no: 2000,
      passed: false,
    });
    // B alone is 20 % of the voters' influence: just the quorum.
    expect(weightedTally([{ houseId: "b", choice: "yes" }], influence)).toMatchObject({ quorumMet: true, passed: true });
    expect(weightedTally([], influence).passed).toBe(false);
  });

  it("lets a house above half of the whole city declare itself lord, given a town hall", () => {
    expect(canDeclareLord(0.6, 0, null, 0)).toBe("no_town_hall");
    expect(canDeclareLord(0.5, 1, null, 0)).toBe("not_enough_influence");
    expect(canDeclareLord(0.6, 1, 100, 50)).toBe("lord_cooldown");
    expect(canDeclareLord(0.6, 1, 100, 100)).toBeNull();
    expect(lordRules(0.51)).toBe(true);
    expect(lordRules(0.5)).toBe(false);
  });

  it("deposes the lord when the opposition's yes reaches a third of the whole city", () => {
    expect(conspiracyPasses({ yes: 1200, no: 0 }, influence)).toBe(true);
    expect(conspiracyPasses({ yes: 1100, no: 0 }, influence)).toBe(false);
    expect(conspiracyPasses({ yes: 1200, no: 1300 }, influence)).toBe(false);
  });
});

describe("town hall", () => {
  it("shortens votes with every level, to half at most", () => {
    const base = BALANCE.council.voteDurationMs;
    expect(voteDurationAt(false, 0)).toBe(base);
    expect(voteDurationAt(false, 2)).toBe(Math.round(base * 0.8));
    expect(voteDurationAt(false, 9)).toBe(Math.round(base * BALANCE.townHall.minVoteShare));
    expect(voteDurationAt(true, 0)).toBe(BALANCE.council.siegeVoteDurationMs);
  });
});

describe("shares", () => {
  const value = 3000;

  it("cost more the more of them players hold, with the market fee and a lord's premium", () => {
    expect(sharePrice(value, 0)).toBe(30);
    expect(sharePrice(value, S.perHouse)).toBe(60);
    const fee = marketFee(1) ?? 0;
    const two = buyShares(value, 0, 2, fee, false);
    expect(two.silver).toBe(Math.ceil((30 + 30.3) * (1 + fee)));
    expect(two.fee).toBe(Math.ceil((30 + 30.3) * fee));
    expect(buyShares(value, 0, 2, 0, true).silver).toBe(Math.ceil((30 + 30.3) * (1 + BALANCE.lord.sharePremium)));
  });

  it("sell back for less than they cost: the price falls back and the fee goes to the treasury", () => {
    const fee = marketFee(1) ?? 0;
    const bought = buyShares(value, 0, 10, fee, false);
    const sold = sellShares(value, 10, 10, fee);
    expect(sold.silver).toBeLessThan(bought.silver);
    expect(sellShares(value, 10, 10, 0).silver).toBe(buyShares(value, 0, 10, 0, false).silver - 1);
  });

  it("cannot be traded without a market, and get cheaper to trade as it grows", () => {
    expect(marketFee(0)).toBeNull();
    expect(marketFee(1)).toBeGreaterThan(marketFee(5) ?? 1);
    expect(marketFee(9)).toBe(marketFee(5));
  });

  it("pay dividends as silver income, which settling adds to the house", () => {
    expect(dividendRate(value, S.perHouse)).toBeCloseTo(value * S.dividendPerPointHour);
    const h = { ...house([]), income: { silver: dividendRate(value, 50) } };
    expect(computeFlows(h, h.resources).rates.silver).toBeCloseTo(dividendRate(value, 50));
    const after = settle(h, 10 * HOUR);
    expect(after.resources.silver - h.resources.silver).toBeCloseTo(10 * dividendRate(value, 50));
    // Dividends are not production: no tax, no score.
    expect(after.produced).toBe(h.produced);
  });

  it("buys the other holders out at the base price on a takeover", () => {
    const payouts = buyOut(value, new Map([["taker", 51], ["minor", 9], ["none", 0]]), "taker");
    expect([...payouts]).toEqual([["minor", Math.ceil(30 * 9)]]);
  });
});

describe("NPC houses", () => {
  it("own the city plots of their district nearest the square, one house per district", () => {
    const layout = generateCityLayout();
    const estates = npcEstates(layout);
    expect(estates).toHaveLength(BALANCE.npc.housesPerCity);
    expect(new Set(estates.map((e) => e.district)).size).toBe(BALANCE.npc.housesPerCity);
    for (const e of estates) {
      expect(e.plots).toHaveLength(BALANCE.npc.estate.length);
      expect(e.plots.every((p) => p.plot.kind === "city" && p.plot.district === e.district)).toBe(true);
      expect(npcEstateValue(e)).toBeGreaterThan(0);
    }
    const keys = estates.flatMap((e) => e.plots.map((p) => `${p.plot.x},${p.plot.y}`));
    expect(new Set(keys).size).toBe(keys.length);
  });
});
