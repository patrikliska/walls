import { describe, expect, it } from "vitest";
import { estates, signedArea, type EstatePlot } from "../src/map/estates.ts";

const plot = (x: number, y: number, owner: string | null = "h:a", kind: "city" | "rural" = "city"): EstatePlot => ({
  id: `${x},${y}`,
  x,
  y,
  kind,
  owner,
});
const m = 0.1;

describe("estates", () => {
  it("joins neighbouring plots of one owner and kind, and leaves single plots alone", () => {
    const found = estates(
      [plot(0, 0), plot(1, 0), plot(5, 5), plot(2, 0, "h:b"), plot(0, 1, "h:a", "rural"), plot(9, 9, null), plot(9, 8, null)],
      m,
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.cells.map((c) => c.plotId)).toEqual(["0,0", "1,0"]);
  });

  it("never joins plots across a lane: plots in different blocks make separate estates (M9)", () => {
    const inBlock = (x: number, y: number, block: number): EstatePlot => ({ ...plot(x, y), block });
    const found = estates([inBlock(0, 0, 0), inBlock(1, 0, 0), inBlock(2, 0, 1), inBlock(3, 0, 1)], m);
    expect(found.map((e) => e.cells.map((c) => c.plotId))).toEqual([
      ["0,0", "1,0"],
      ["2,0", "3,0"],
    ]);
  });

  it("outlines one yard round the estate, inset at the outer corners", () => {
    const [estate] = estates([plot(0, 0), plot(1, 0)], m);
    if (!estate) throw new Error("no estate");
    // Two cells side by side have six outer sides.
    expect(estate.edges).toHaveLength(6);
    expect(estate.outlines).toHaveLength(1);
    const outline = estate.outlines[0] ?? [];
    expect(outline).toHaveLength(4);
    const xs = outline.map((p) => p.x);
    const ys = outline.map((p) => p.y);
    expect(Math.min(...xs)).toBeCloseTo(m);
    expect(Math.max(...xs)).toBeCloseTo(2 - m);
    expect(Math.min(...ys)).toBeCloseTo(m);
    expect(Math.max(...ys)).toBeCloseTo(1 - m);
  });

  it("reaches past a concave corner so the outline closes, and cuts holes for foreign plots inside", () => {
    // An L: the corner at (1, 1) turns inwards.
    const [l] = estates([plot(0, 0), plot(1, 0), plot(0, 1)], m);
    expect(l?.outlines).toHaveLength(1);
    expect(l?.outlines[0]).toHaveLength(6);
    expect(l?.outlines[0]?.some((p) => Math.abs(p.x - (1 - m)) < 1e-9 && Math.abs(p.y - (1 - m)) < 1e-9)).toBe(true);

    // A ring of eight plots round a foreign one: one outline outside, one hole, with opposite signs.
    const ring = [0, 1, 2].flatMap((y) => [0, 1, 2].filter((x) => x !== 1 || y !== 1).map((x) => plot(x, y)));
    const [estate] = estates([...ring, plot(1, 1, "h:b")], m);
    expect(estate?.outlines).toHaveLength(2);
    const [a, b] = (estate?.outlines ?? []).map(signedArea);
    expect(Math.sign(a ?? 0)).toBe(-Math.sign(b ?? 0));
  });
});
