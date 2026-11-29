import { describe, expect, it } from "vitest";
import { BALANCE, blockOf, generateCityLayout, npcEstates, pickStartingPlots, startingHouseState } from "../src/index.ts";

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

describe("the blocks layout (M9)", () => {
  const layout = generateCityLayout("blocks");
  const { innerSize, blockSize } = BALANCE.city.blocks;

  it("cuts the walled area into blocks of 3 x 3 that cover every city plot", () => {
    expect(layout.kind).toBe("blocks");
    expect(layout.inner.w).toBe(innerSize);
    expect(layout.blocks).toHaveLength(36);
    expect(layout.blocks.every((b) => b.w === blockSize && b.h === blockSize)).toBe(true);
    const city = layout.plots.filter((p) => p.kind === "city");
    expect(city).toHaveLength(320);
    expect(city.every((p) => blockOf(layout, p.x, p.y) >= 0)).toBe(true);
    expect(layout.plots.filter((p) => p.kind === "rural" && blockOf(layout, p.x, p.y) >= 0)).toEqual([]);
  });

  it("keeps blocks off the streets and apart from each other", () => {
    for (const b of layout.blocks) {
      for (const s of layout.streets) {
        const apart = b.x + b.w <= s.x || s.x + s.w <= b.x || b.y + b.h <= s.y || s.y + s.h <= b.y;
        expect(apart).toBe(true);
      }
    }
    const cells = layout.blocks.flatMap((b) => [0, 1, 2].flatMap((dx) => [0, 1, 2].map((dy) => `${b.x + dx},${b.y + dy}`)));
    expect(new Set(cells).size).toBe(cells.length);
  });

  it("leaves the classic layout without blocks", () => {
    const classic = generateCityLayout();
    expect(classic.kind).toBe("classic");
    expect(classic.blocks).toEqual([]);
    expect(classic.plots.filter((p) => p.kind === "city")).toHaveLength(192);
  });

  it("has room for 50 houses and the NPC houses", () => {
    const npcPlots = BALANCE.npc.housesPerCity * BALANCE.npc.estate.length;
    const needed = BALANCE.city.maxHouses * BALANCE.house.startingCityPlots + npcPlots;
    expect(layout.plots.filter((p) => p.kind === "city").length).toBeGreaterThan(needed);
  });

  it("puts each NPC house in the inner block of its district, by the square", () => {
    for (const estate of npcEstates(layout)) {
      const blocks = new Set(estate.plots.map(({ plot }) => blockOf(layout, plot.x, plot.y)));
      expect(blocks.size).toBe(1);
    }
  });

  it("starts every house in one row of a block, three houses to a block", () => {
    const taken = new Set(npcEstates(layout).flatMap((e) => e.plots.map(({ plot }) => `${plot.x},${plot.y}`)));
    const byBlock = new Map<number, number>();
    for (let i = 0; i < BALANCE.city.maxHouses; i++) {
      const picked = pickStartingPlots(layout, (i % 4) as 0 | 1 | 2 | 3, taken);
      const city = picked.filter((p) => p.kind === "city");
      expect(city).toHaveLength(BALANCE.house.startingCityPlots);
      const blocks = new Set(city.map((p) => blockOf(layout, p.x, p.y)));
      expect(blocks.size).toBe(1);
      const [block = -1] = blocks;
      byBlock.set(block, (byBlock.get(block) ?? 0) + 1);
      for (const p of picked) taken.add(`${p.x},${p.y}`);
    }
    expect(Math.max(...byBlock.values())).toBeLessThanOrEqual(3);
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
