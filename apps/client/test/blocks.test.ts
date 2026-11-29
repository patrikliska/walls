import { generateCityLayout } from "@hradby/rules";
import { describe, expect, it } from "vitest";
import { IDENTITY, blockFrames, blockLanes, frameLookup, framed, laneCrossings, laneDecor } from "../src/map/blocks.ts";

describe("lanes between blocks (M9)", () => {
  it("runs one lane along the shared edge of two blocks", () => {
    const lanes = blockLanes([
      { x: 0, y: 0, w: 3, h: 3 },
      { x: 3, y: 0, w: 3, h: 3 },
    ]);
    expect(lanes).toEqual([{ alongX: false, line: 3, from: 0, to: 3 }]);
  });

  it("joins the edges of a row of blocks into one straight lane", () => {
    const blocks = [0, 3, 6].flatMap((y) => [0, 3].map((x) => ({ x, y, w: 3, h: 3 })));
    expect(blockLanes(blocks).filter((l) => !l.alongX)).toEqual([{ alongX: false, line: 3, from: 0, to: 9 }]);
  });

  it("gives the city two lanes each way in every quarter, crossing four times", () => {
    const layout = generateCityLayout("blocks");
    const lanes = blockLanes(layout.blocks);
    expect(lanes).toHaveLength(16);
    expect(laneCrossings(lanes)).toHaveLength(16);
  });

  it("has no lanes in the classic layout", () => {
    expect(blockLanes(generateCityLayout().blocks)).toEqual([]);
  });
});

describe("block frames", () => {
  const width = 0.5;

  it("shrinks a block evenly so a lane fits on each side it shares", () => {
    const blocks = [0, 3, 6].map((x) => ({ x, y: 0, w: 3, h: 3 }));
    const [first, middle, last] = blockFrames(blocks, width);
    for (const f of [first, middle, last]) expect(f?.s).toBeCloseTo((3 - width) / 3);
    // The middle block has lanes on both sides: it sits between them, half a lane in from each edge.
    const m = middle ?? IDENTITY;
    expect(framed(m, 3, 0).x).toBeCloseTo(3 + width / 2);
    expect(framed(m, 6, 0).x).toBeCloseTo(6 - width / 2);
    // The first block has its lane on the right only: it keeps clear of it.
    expect(framed(first ?? IDENTITY, 3, 0).x).toBeLessThanOrEqual(3 - width / 2 + 1e-9);
    // No lane above or below: the block is centred there.
    expect(framed(m, 0, 1.5).y).toBeCloseTo(1.5);
  });

  it("keeps every drawn block clear of every lane", () => {
    const layout = generateCityLayout("blocks");
    const frameOf = frameLookup(layout, width);
    const lanes = blockLanes(layout.blocks);
    for (const b of layout.blocks) {
      const f = frameOf(b.x, b.y);
      const lo = framed(f, b.x, b.y);
      const hi = framed(f, b.x + b.w, b.y + b.h);
      for (const lane of lanes) {
        const [a0, a1, across] = lane.alongX ? [lo.x, hi.x, [lo.y, hi.y]] : [lo.y, hi.y, [lo.x, hi.x]];
        if (a1 <= lane.from || a0 >= lane.to) continue;
        const [c0 = 0, c1 = 0] = across as number[];
        const clear = c1 <= lane.line - width / 2 + 1e-9 || c0 >= lane.line + width / 2 - 1e-9;
        expect(clear).toBe(true);
      }
    }
  });

  it("leaves plots outside blocks as they are", () => {
    const layout = generateCityLayout("blocks");
    expect(frameLookup(layout, width)(0, 0)).toBe(IDENTITY);
    expect(frameLookup(generateCityLayout(), width)(10, 10)).toBe(IDENTITY);
  });
});

describe("lane decor", () => {
  it("puts a tree or a lantern at every crossing and a lantern where a lane meets a street", () => {
    const layout = generateCityLayout("blocks");
    const lanes = blockLanes(layout.blocks);
    const street = (x: number, y: number) => layout.streets.some((s) => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h);
    const decor = laneDecor(lanes, 0.5, street);
    // 16 crossings; each lane meets a street at its inner end (16 lanes), its outer end is at the wall.
    expect(decor).toHaveLength(16 + 16);
    expect(decor.every((d) => d.kind === "lamp" || d.kind.startsWith("tree"))).toBe(true);
    expect(laneDecor(lanes, 0.5, street)).toEqual(decor);
  });
});
