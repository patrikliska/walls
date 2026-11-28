import { generateCityLayout } from "@hradby/rules";
import { describe, expect, it } from "vitest";
import { gatePlacement } from "../src/map/drawCity.ts";
import { spriteBetween, toScreen, type Affine } from "../src/map/iso.ts";
import { gateFeet } from "../src/map/measure.ts";
import { GATE_SPRITE } from "../src/map/style.ts";

const apply = (t: Affine, u: number, v: number) => ({ x: t.a * u + t.c * v + t.tx, y: t.b * u + t.d * v + t.ty });

/** A gatehouse-like image: a body whose foot runs at the isometric slope, a roof eave overhanging on the left. */
function gateImage(width: number, height: number) {
  const data = new Uint8Array(width * height * 4);
  const solid = (x: number, y: number) => data.set([200, 200, 200, 255], (y * width + x) * 4);
  for (let x = 10; x <= 90; x++) {
    const foot = Math.floor(50 + 0.5 * (x - 10));
    for (let y = 20; y <= foot; y++) solid(x, y);
  }
  // The right tower's side, going back up from its front corner at (90, 90).
  for (let x = 91; x <= 98; x++) for (let y = 30; y <= 90 - (x - 90) * 0.5; y++) solid(x, y);
  // An eave sticking out left of the body, high up.
  for (let x = 2; x < 10; x++) for (let y = 14; y <= 22; y++) solid(x, y);
  return data;
}

describe("gatehouse art", () => {
  it("finds the feet of the towers, not the eaves above them", () => {
    const feet = gateFeet(gateImage(100, 100), 100, 100);
    expect(feet.right).toEqual({ x: 90, y: 90 });
    expect(feet.left).toEqual({ x: 10, y: 50 });
  });

  it("maps two image points onto two screen points, keeping the image upright", () => {
    const t = spriteBetween({ x: 10, y: 50 }, { x: 90, y: 92 }, { x: 0, y: 0 }, { x: 160, y: 80 });
    expect(apply(t, 10, 50)).toEqual({ x: 0, y: 0 });
    expect(apply(t, 90, 92).x).toBeCloseTo(160);
    expect(apply(t, 90, 92).y).toBeCloseTo(80);
    expect(t.c).toBe(0);
    expect(t.d).toBe(t.a);
    // Mirrored when the second point lies to the left of the first.
    expect(spriteBetween({ x: 0, y: 0 }, { x: 10, y: 5 }, { x: 0, y: 0 }, { x: -20, y: 10 }).a).toBeLessThan(0);
  });

  it("stands each gatehouse centred on its road, in front of the wall", () => {
    const layout = generateCityLayout();
    for (const gate of layout.gates) {
      const place = gatePlacement(gate);
      const { x, y, w, h } = gate.rect;
      const road = place.alongX ? x + w / 2 : y + h / 2;
      expect((place.start + place.end) / 2).toBe(road);
      expect(place.end - place.start).toBe(GATE_SPRITE.span);
      const across = place.alongX ? place.left.y : place.left.x;
      expect(across).toBe((place.alongX ? y : x) + 0.5 + GATE_SPRITE.front);
      // The left foot is further back (higher up the screen) than the right one.
      expect(toScreen(place.left.x, place.left.y).y).toBeLessThan(toScreen(place.right.x, place.right.y).y);
    }
  });
});
