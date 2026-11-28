import { describe, expect, it } from "vitest";
import { forest, hash, moatClearance, plotDecor, squareDecor } from "../src/map/scenery.ts";

describe("scenery", () => {
  it("hashes the same inputs to the same number in [0, 1)", () => {
    expect(hash(3, 4, 5)).toBe(hash(3, 4, 5));
    expect(hash(3, 4, 5)).not.toBe(hash(4, 3, 5));
    for (let i = 0; i < 100; i++) {
      const h = hash(i, -i, 7);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
    }
  });

  it("grows the forest only outside the map and off the roads, the same every time", () => {
    const onRoad = (x: number) => x === 5;
    const trees = forest(10, 6, onRoad);
    expect(trees.length).toBeGreaterThan(20);
    expect(forest(10, 6, onRoad)).toEqual(trees);
    for (const t of trees) {
      const cellX = Math.floor(t.x);
      const cellY = Math.floor(t.y);
      expect(cellX >= 0 && cellX < 10 && cellY >= 0 && cellY < 10).toBe(false);
      expect(cellX).not.toBe(5);
    }
  });

  it("keeps decor on an empty plot inside that plot", () => {
    for (let x = 0; x < 20; x++) {
      for (const d of plotDecor(x, 3, true)) {
        expect(Math.floor(d.x)).toBe(x);
        expect(Math.floor(d.y)).toBe(3);
      }
    }
  });

  it("moves what stands just outside the walls away from the moat, and nothing else", () => {
    const inner = { x: 4, y: 4, w: 16, h: 16 };
    // The wall ring is 3..20; the row just outside it is 2 and 21.
    expect(moatClearance(10, 2, inner, 0.3, 0.75)).toEqual({ dx: 0, dy: -0.3, scale: 0.75 });
    expect(moatClearance(21, 10, inner, 0.3, 0.75)).toEqual({ dx: 0.3, dy: 0, scale: 0.75 });
    expect(moatClearance(2, 21, inner, 0.3, 0.75)).toEqual({ dx: -0.3, dy: 0.3, scale: 0.75 });
    expect(moatClearance(10, 10, inner, 0.3, 0.75)).toEqual({ dx: 0, dy: 0, scale: 1 });
    expect(moatClearance(10, 1, inner, 0.3, 0.75)).toEqual({ dx: 0, dy: 0, scale: 1 });
  });

  it("puts the fountain in the middle of the square and the rest on it", () => {
    const square = { x: 10, y: 10, w: 4, h: 4 };
    const decor = squareDecor(square);
    expect(decor.find((d) => d.kind === "fountain")).toMatchObject({ x: 12, y: 12 });
    for (const d of decor) {
      expect(d.x).toBeGreaterThan(10);
      expect(d.x).toBeLessThan(14);
      expect(d.y).toBeGreaterThan(10);
      expect(d.y).toBeLessThan(14);
    }
  });
});
