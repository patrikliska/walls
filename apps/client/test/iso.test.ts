import { describe, expect, it } from "vitest";
import {
  area,
  box,
  depth,
  diamond,
  fit,
  groundTexture,
  mapBounds,
  prism,
  silhouette,
  toGrid,
  toScreen,
  wallTexture,
  wallTileCell,
  zoomAt,
  type Affine,
} from "../src/map/iso.ts";
import { forLevel } from "../src/map/art.ts";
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

  it("lays textures flat on the ground", () => {
    const apply = (t: Affine, u: number, v: number) => ({ x: t.a * u + t.c * v + t.tx, y: t.b * u + t.d * v + t.ty });
    // One copy of a 600 px texture covers 3 × 3 cells of ground.
    const ground = groundTexture(600, 3);
    expect(apply(ground, 600, 0)).toEqual(toScreen(3, 0));
    expect(apply(ground, 600, 600)).toEqual(toScreen(3, 3));
  });

  it("stands a wall tile on its foot and runs it along the wall at the isometric slope", () => {
    const apply = (t: Affine, u: number, v: number) => ({ x: t.a * u + t.c * v + t.tx, y: t.b * u + t.d * v + t.ty });
    const origin = toScreen(3, 5.5);
    // A 100 px tall tile with its foot at row 98, two map units tall, twice as tall as wide.
    const alongX = wallTexture(true, origin, 100, 98, 2, 2);
    expect(apply(alongX, 0, 98)).toEqual(origin);
    expect(apply(alongX, 0, 0).y).toBeCloseTo(origin.y - (98 / 100) * 2 * 32);
    // One cell further along the wall is one cell further along x, on the ground.
    const cell = wallTileCell(alongX);
    expect(apply(alongX, cell, 98)).toEqual(toScreen(4, 5.5));
    // Along y the tile is mirrored and still follows the grid.
    const alongY = wallTexture(false, origin, 100, 98, 2, 2);
    expect(apply(alongY, wallTileCell(alongY), 98)).toEqual(toScreen(3, 6.5));
  });

  it("outlines any rectangle of cells, a single cell being its diamond", () => {
    expect(area({ x0: 0, y0: 0, x1: 1, y1: 1 })).toEqual(diamond(0, 0));
    expect(prism({ x0: 0, y0: 0, x1: 2, y1: 1 }, 1).top).toHaveLength(8);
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

describe("map art", () => {
  it("falls back to the highest level below that has art", () => {
    const one = { label: "one" } as never;
    const three = { label: "three" } as never;
    expect(forLevel([one, undefined, three], 3)).toBe(three);
    expect(forLevel([one, undefined, three], 2)).toBe(one);
    expect(forLevel([one, undefined, three], 5)).toBe(three);
    expect(forLevel([], 1)).toBeUndefined();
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
