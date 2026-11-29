import { describe, expect, it } from "vitest";
import {
  BALANCE,
  canGrow,
  canWage,
  cityInfluence,
  exileStores,
  exileTally,
  grudgeMorale,
  isCamp,
  mapDistance,
  nearestFreeSite,
  simulateSiege,
  sitePosition,
  validateExile,
  withResources,
  type SiegeInput,
} from "../src/index.ts";

const influence = (weights: Record<string, number>) =>
  cityInfluence({
    houses: Object.entries(weights).map(([id, property]) => ({ id, property, shares: new Map() })),
    npcs: [],
  });

describe("validateExile", () => {
  it("allows another house of the city, but not oneself or the ruling lord", () => {
    expect(validateExile({ inCity: true, isLord: false }, false)).toBeNull();
    expect(validateExile({ inCity: false, isLord: false }, false)).toBe("house_not_in_city");
    expect(validateExile({ inCity: true, isLord: false }, true)).toBe("cannot_exile_self");
    expect(validateExile({ inCity: true, isLord: true }, false)).toBe("target_is_lord");
  });
});

describe("exileTally", () => {
  it("needs a majority of the influence cast and of the houses that voted", () => {
    const city = influence({ big: 600, a: 100, b: 100, c: 100, d: 100 });
    // The strong house alone cannot drive out a weaker one, though it outweighs everybody.
    const alone = exileTally(
      [
        { houseId: "big", choice: "yes" },
        { houseId: "a", choice: "no" },
        { houseId: "b", choice: "no" },
      ],
      city,
    );
    expect(alone.yes).toBeGreaterThan(alone.no);
    expect(alone.passed).toBe(false);
    // Many small houses cannot outvote a heavier no either.
    const many = exileTally(
      [
        { houseId: "a", choice: "yes" },
        { houseId: "b", choice: "yes" },
        { houseId: "c", choice: "yes" },
        { houseId: "big", choice: "no" },
      ],
      city,
    );
    expect(many.yesHouses).toBe(3);
    expect(many.passed).toBe(false);
    // Both majorities together pass.
    const both = exileTally(
      [
        { houseId: "big", choice: "yes" },
        { houseId: "a", choice: "yes" },
        { houseId: "b", choice: "no" },
      ],
      city,
    );
    expect(both.passed).toBe(true);
  });

  it("still needs the quorum", () => {
    const city = influence({ a: 10, b: 1000 });
    expect(exileTally([{ houseId: "a", choice: "yes" }], city).passed).toBe(false);
  });
});

describe("camps", () => {
  it("are cities whose walls are still at the camp level", () => {
    expect(isCamp(BALANCE.camp.wallsLevel)).toBe(true);
    expect(isCamp(BALANCE.fortifications.startLevel)).toBe(false);
    expect(canWage(BALANCE.camp.wallsLevel)).toBe(false);
    expect(canWage(1)).toBe(true);
  });

  it("can grow once enough houses have joined", () => {
    expect(canGrow(BALANCE.camp.housesToGrow - 1)).toBe(false);
    expect(canGrow(BALANCE.camp.housesToGrow)).toBe(true);
  });

  it("stand on the free site nearest the city the exiles left", () => {
    const taken = new Set([0, 1, 2, 3]);
    const site = nearestFreeSite(1, taken);
    expect(site).not.toBeNull();
    const from = sitePosition(1);
    const best = Math.min(
      ...Array.from({ length: BALANCE.world.sites }, (_, i) => i)
        .filter((i) => !taken.has(i))
        .map((i) => mapDistance(from, sitePosition(i))),
    );
    expect(mapDistance(from, sitePosition(site ?? 0))).toBeCloseTo(best);
    expect(nearestFreeSite(0, new Set(Array.from({ length: BALANCE.world.sites }, (_, i) => i)))).toBeNull();
  });

  it("receive an exile's stores, but never less than a new house starts with", () => {
    const stores = exileStores(withResources({ wood: 1000, stone: 3, iron: 7 }));
    expect(stores.wood).toBe(1000);
    expect(stores.stone).toBe(BALANCE.house.startingResources.stone);
    expect(stores.iron).toBe(7);
    expect(stores.silver).toBe(BALANCE.house.startingResources.silver);
  });
});

describe("the grudge", () => {
  it("adds strength for the share of men bearing it", () => {
    expect(grudgeMorale([{ men: 30, grudge: true }, { men: 10, grudge: false }])).toBeCloseTo(BALANCE.exile.grudgeBonus * 0.75);
    expect(grudgeMorale([{ men: 10, grudge: false }])).toBe(0);
    expect(grudgeMorale([])).toBe(0);
  });

  it("makes the side bearing it stronger in a siege", () => {
    const input: SiegeInput = {
      seed: 7,
      attackers: [{ houseId: "a", men: 60 }],
      defenders: [{ houseId: "d", men: 40, post: "wall", sortie: true }],
      attackerBarracks: 0,
      defenderBarracks: 0,
      wallsLevel: 1,
      gateLevel: 1,
      rural: [],
      city: [],
    };
    const plain = simulateSiege(input);
    const angry = simulateSiege({ ...input, attackerMorale: 0.5 });
    const lost = (r: typeof plain) => Object.values(r.defenderLosses).reduce((a, b) => a + b, 0);
    expect(lost(angry)).toBeGreaterThan(lost(plain));
    // Without morale the simulation is exactly what it was.
    expect(simulateSiege({ ...input, attackerMorale: 0, defenderMorale: 0 })).toEqual(plain);
  });
});
