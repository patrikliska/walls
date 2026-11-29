import { describe, expect, it } from "vitest";
import { ORDINARIES, armsOf, ordinaryShapes, type Tincture } from "../src/heraldry.ts";

const metals: Tincture[] = ["or", "argent"];

describe("arms", () => {
  it("are the same for a house every time, and differ between houses", () => {
    expect(armsOf("house-1")).toEqual(armsOf("house-1"));
    const many = new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(armsOf(`house-${i}`))));
    expect(many.size).toBeGreaterThan(25);
  });

  it("give the viewer's house a red field and nobody else a red or blue one", () => {
    expect(armsOf("anyone", "own").field).toBe("gules");
    for (let i = 0; i < 60; i++) expect(["gules", "azure"]).not.toContain(armsOf(`h${i}`).field);
    for (let i = 0; i < 20; i++) expect(["sable", "argent"]).toContain(armsOf(`n${i}`, "npc").field);
  });

  it("keep a colour on a metal or a metal on a colour", () => {
    for (let i = 0; i < 60; i++) {
      const { field, charge } = armsOf(`h${i}`);
      expect(metals.includes(field)).not.toBe(metals.includes(charge));
    }
  });

  it("draw every ordinary inside the shield", () => {
    for (const ordinary of ORDINARIES) {
      const shapes = ordinaryShapes(ordinary);
      expect(shapes.length).toBeGreaterThan(0);
      for (const p of shapes.flat()) {
        expect(p.x).toBeGreaterThanOrEqual(-1e-9);
        expect(p.x).toBeLessThanOrEqual(1 + 1e-9);
        expect(p.y).toBeGreaterThanOrEqual(-1e-9);
        expect(p.y).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  });
});
