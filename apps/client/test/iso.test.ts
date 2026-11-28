import { describe, expect, it } from "vitest";
import { box, depth, diamond, fit, mapBounds, silhouette, toGrid, toScreen, zoomAt } from "../src/map/iso.ts";
import { shapeAt } from "../src/map/style.ts";

describe("isometric projection", () => {
  it("puts the x axis to the lower right and the y axis to the lower left", () => {
    expect(toScreen(1, 0)).toEqual({ x: 32, y: 16 });
    expect(toScreen(0, 1)).toEqual({ x: -32, y: 16 });
    expect(toScreen(0, 0, undefined, 1)).toEqual({ x: 0, y: -32 });
  });

  it("maps screen points back to the grid", () => {
    for (const [x, y] of [
      [0, 0],
      [3.5, 7.25],
      [23, 1],
    ] as const) {
      const s = toScreen(x, y);
      const g = toGrid(s.x, s.y);
      expect(g.x).toBeCloseTo(x);
      expect(g.y).toBeCloseTo(y);
    }
  });

  it("draws a cell as a diamond and a building's click area up to its height", () => {
    expect(diamond(0, 0)).toEqual([0, 0, 32, 16, 0, 32, -32, 16]);
    expect(silhouette(0, 0, 0)).toEqual(diamond(0, 0));
    expect(silhouette(0, 0, 1)).toHaveLength(12);
    expect(Math.min(...silhouette(0, 0, 1).filter((_, i) => i % 2 === 1))).toBe(-32);
  });

  it("gives a box faces that reach from its base to its top", () => {
    const faces = box(0, 0, 0, 1, undefined, 0.5);
    const ys = faces.left.filter((_, i) => i % 2 === 1);
    expect(Math.min(...ys)).toBe(toScreen(0, 1, undefined, 1).y);
    expect(Math.max(...ys)).toBe(toScreen(1, 1, undefined, 0.5).y);
  });

  it("draws cells further back first", () => {
    expect(depth(2, 3)).toBeLessThan(depth(3, 3));
  });
});

describe("camera", () => {
  it("fits the whole map into the viewport", () => {
    const bounds = mapBounds(24, 2);
    const camera = fit(bounds, 800, 600, 10);
    const left = bounds.minX * camera.scale + camera.x;
    const right = bounds.maxX * camera.scale + camera.x;
    const top = bounds.minY * camera.scale + camera.y;
    const bottom = bounds.maxY * camera.scale + camera.y;
    expect(left).toBeGreaterThanOrEqual(9.99);
    expect(right).toBeLessThanOrEqual(790.01);
    expect(top).toBeGreaterThanOrEqual(9.99);
    expect(bottom).toBeLessThanOrEqual(590.01);
  });

  it("zooms around a point without moving it, within limits", () => {
    const camera = { scale: 1, x: 100, y: 50 };
    const zoomed = zoomAt(camera, 2, 300, 200, { min: 0.5, max: 4 });
    expect(zoomed.scale).toBe(2);
    // The world point under (300, 200) stays under it.
    expect((300 - zoomed.x) / zoomed.scale).toBeCloseTo((300 - camera.x) / camera.scale);
    expect((200 - zoomed.y) / zoomed.scale).toBeCloseTo((200 - camera.y) / camera.scale);
    expect(zoomAt(camera, 100, 0, 0, { min: 0.5, max: 4 }).scale).toBe(4);
  });
});

describe("building shapes", () => {
  it("grow taller and wider with each level", () => {
    const one = shapeAt("home", 1);
    const three = shapeAt("home", 3);
    expect(three.height).toBeGreaterThan(one.height);
    expect(three.inset).toBeLessThan(one.inset);
  });
});
