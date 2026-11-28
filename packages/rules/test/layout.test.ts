import { describe, expect, it } from "vitest";
import { BALANCE, generateCityLayout, pickStartingPlots, startingHouseState } from "../src/index.ts";

describe("generateCityLayout", () => {
  const layout = generateCityLayout();

  it("is deterministic", () => {
    expect(generateCityLayout()).toEqual(layout);
  });

  it("has room for a full city of starting houses in every district", () => {
    for (const district of [0, 1, 2, 3] as const) {
      const cityPlots = layout.plots.filter((p) => p.kind === "city" && p.district === district).length;
      const housesPerDistrict = Math.ceil(BALANCE.city.maxHouses / BALANCE.city.districts);
      expect(cityPlots).toBeGreaterThanOrEqual(housesPerDistrict * BALANCE.house.startingCityPlots);
    }
  });

  it("puts four gates in the walls and no plots on streets", () => {
    expect(layout.gates.map((g) => g.side)).toEqual(["north", "east", "south", "west"]);
    const onStreet = layout.plots.filter((p) =>
      layout.streets.some((s) => p.x >= s.x && p.x < s.x + s.w && p.y >= s.y && p.y < s.y + s.h),
    );
    expect(onStreet).toEqual([]);
  });
});

describe("pickStartingPlots", () => {
  const layout = generateCityLayout();

  it("gives city and rural plots in the chosen district, skipping taken ones", () => {
    const first = pickStartingPlots(layout, 2, new Set());
    const second = pickStartingPlots(layout, 2, new Set(first.map((p) => `${p.x},${p.y}`)));
    for (const picked of [first, second]) {
      expect(picked.filter((p) => p.kind === "city")).toHaveLength(BALANCE.house.startingCityPlots);
      expect(picked.filter((p) => p.kind === "rural")).toHaveLength(BALANCE.house.startingRuralPlots);
      expect(picked.every((p) => p.district === 2)).toBe(true);
    }
    const keys = new Set([...first, ...second].map((p) => `${p.x},${p.y}`));
    expect(keys.size).toBe(first.length + second.length);
  });
});

describe("startingHouseState", () => {
  it("places the starting buildings, finished, with starting resources", () => {
    const state = startingHouseState(1000, ["p1", "p2", "p3"], ["b1"], 0.15);
    expect(state.buildings).toEqual([
      { id: "b1", type: "home", plotId: "p1", level: 1, status: "active", completesAt: null, order: 0 },
    ]);
    expect(state.resources.wood).toBe(BALANCE.house.startingResources.wood);
    expect(state.settledAt).toBe(1000);
  });
});
