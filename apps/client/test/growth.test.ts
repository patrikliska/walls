import { describe, expect, it } from "vitest";
import { yardDecor } from "../src/map/scenery.ts";
import { BUILDING_SPRITE, buildingFoot, buildingWidth } from "../src/map/style.ts";

describe("buildings growing with their level", () => {
  it("grows from a small cottage at level 1 to the whole plot at the top level", () => {
    const widths = [1, 2, 3, 4, 5].map((level) => buildingWidth(level, 5));
    expect(widths[0]).toBe(BUILDING_SPRITE.small);
    expect(widths[4]).toBe(BUILDING_SPRITE.full);
    for (let i = 1; i < widths.length; i++) expect(widths[i]).toBeGreaterThan(widths[i - 1] ?? Infinity);
    // A cottage leaves at least a quarter of the plot as yard on each side; the top level nearly fills it.
    expect(BUILDING_SPRITE.small).toBeLessThanOrEqual(0.5);
    expect(BUILDING_SPRITE.full).toBeGreaterThanOrEqual(0.85);
  });

  it("clamps levels outside the range and never lets a shared building outgrow its plot", () => {
    expect(buildingWidth(0, 5)).toBe(buildingWidth(1, 5));
    expect(buildingWidth(9, 5)).toBe(buildingWidth(5, 5));
    expect(buildingWidth(1, 5, true)).toBeGreaterThan(buildingWidth(1, 5));
    expect(buildingWidth(5, 5, true)).toBeLessThanOrEqual(BUILDING_SPRITE.max);
  });

  it("keeps every footprint on its plot", () => {
    for (let level = 1; level <= 5; level++) {
      for (const shared of [false, true]) {
        const width = buildingWidth(level, 5, shared);
        const front = buildingFoot(width);
        expect(front).toBeLessThanOrEqual(1);
        expect(front - width).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("puts garden things in the yard of a small building only where the building leaves room", () => {
    let small = 0;
    for (let x = 0; x < 40; x++) {
      const decor = yardDecor(x, 7, buildingWidth(1, 5), BUILDING_SPRITE.back);
      small += decor.length;
      for (const d of decor) {
        expect(Math.floor(d.x)).toBe(x);
        expect(Math.floor(d.y)).toBe(7);
      }
      expect(yardDecor(x, 7, buildingWidth(1, 5), BUILDING_SPRITE.back)).toEqual(decor);
      // A building filling its plot leaves no room in the corners.
      expect(yardDecor(x, 7, buildingWidth(5, 5), BUILDING_SPRITE.back)).toEqual([]);
    }
    expect(small).toBeGreaterThan(20);
  });
});
