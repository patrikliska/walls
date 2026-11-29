/**
 * Drawing estates (M8) and the map coloured by domains. The geometry comes from `estates.ts`, the arms from
 * `heraldry.ts`. An estate shows as one yard under all its plots and one banner with its owner's arms; no fences,
 * so the town stays calm. The map of domains tints every plot in its owner's colours.
 */
import { blockOf } from "@hradby/rules";
import type { CityView } from "@hradby/shared";
import { Container, Graphics, Text } from "pixi.js";
import { TINCTURES, armsOf, ordinaryShapes, type Arms } from "../heraldry.ts";
import { colors } from "../theme.ts";
import { IDENTITY, framed, framedDiamond, type Frame } from "./blocks.ts";
import { estates, signedArea, type Estate } from "./estates.ts";
import { depth, toScreen, type Point } from "./iso.ts";
import { ESTATE_LOOK, shade } from "./style.ts";

/** Who owns a plot, as estates.ts takes it: a house's or an NPC house's id with a prefix. */
export function plotOwner(plot: CityView["plots"][number]): string | null {
  if (plot.ownerHouseId) return `h:${plot.ownerHouseId}`;
  if (plot.npcHouseId) return `n:${plot.npcHouseId}`;
  return null;
}

/** The arms of an owner as plotOwner names it, seen by the house `houseId`. */
export function ownerArms(owner: string, houseId: string): Arms {
  const id = owner.slice(2);
  return armsOf(id, owner.startsWith("n:") ? "npc" : id === houseId ? "own" : "other");
}

/** The city's estates: neighbouring plots of one owner. */
export function cityEstates(city: CityView): Estate[] {
  return estates(
    city.plots.map((p) => ({ id: p.id, x: p.x, y: p.y, kind: p.kind, owner: plotOwner(p), block: blockOf(city.layout, p.x, p.y) })),
  );
}

/** Where cells are drawn: in their block's frame (M9). */
type FrameOf = (x: number, y: number) => Frame;

const flat = (points: readonly Point[], frame: Frame = IDENTITY) =>
  points.flatMap((p) => {
    const f = framed(frame, p.x, p.y);
    const s = toScreen(f.x, f.y);
    return [s.x, s.y];
  });

/** One yard of trodden earth under each estate in the town, on the ground under everything that stands. */
export function drawEstateGround(g: Graphics, list: readonly Estate[], frameOf: FrameOf = () => IDENTITY) {
  const { yard, yardAlpha } = ESTATE_LOOK;
  for (const estate of list) {
    if (estate.kind !== "city") continue;
    // All of an estate lies in one block, so in one frame.
    const first = estate.cells[0];
    const frame = first ? frameOf(first.x, first.y) : IDENTITY;
    const outer = estate.outlines.filter((l) => signedArea(l) < 0);
    const holes = estate.outlines.filter((l) => signedArea(l) >= 0);
    for (const loop of outer) g.poly(flat(loop, frame)).fill({ color: yard, alpha: yardAlpha });
    for (const loop of holes) g.poly(flat(loop, frame)).cut();
  }
}

/**
 * A banner on a pole standing at grid point (gx, gy): a cloth in the owner's arms hanging from a crossbar, with
 * a pointed tail, a gold finial on top. Sizes in map units (see ESTATE_LOOK.banner).
 */
export function drawBanner(g: Graphics, gx: number, gy: number, arms: Arms) {
  const { pole, width, cloth, tail } = ESTATE_LOOK.banner;
  const unit = toScreen(0, 0).y - toScreen(0, 0, undefined, 1).y;
  const foot = toScreen(gx, gy);
  const top = { x: foot.x, y: foot.y - unit * pole };
  const w = unit * width;
  const h = unit * cloth;
  const left = top.x + 1.5;
  const y0 = top.y + unit * 0.08;
  g.moveTo(foot.x, foot.y).lineTo(top.x, top.y).stroke({ width: 2.4, color: 0x5b3f26 });
  g.circle(top.x, top.y - 1.5, 2.3).fill(0xd9a82e);
  // The crossbar the cloth hangs from.
  g.moveTo(left - 1, y0).lineTo(left + w + 1, y0).stroke({ width: 1.6, color: 0x5b3f26 });
  const at = (u: number, v: number) => [left + u * w, y0 + v * h];
  const outline = [...at(0, 0), ...at(1, 0), ...at(1, 1), ...at(0.5, 1 + tail), ...at(0, 1)];
  g.poly(outline).fill(TINCTURES[arms.field]);
  for (const shape of ordinaryShapes(arms.ordinary)) g.poly(shape.flatMap((p) => at(p.x, p.y))).fill(TINCTURES[arms.charge]);
  g.poly(outline).stroke({ width: 1, color: shade(TINCTURES[arms.field], 0.55), alpha: 0.9 });
}

/**
 * One banner for every estate, at the front corner of its front-most plot (the one nearest the viewer), where the
 * yard leaves room and the buildings behind do not hide it.
 */
export function drawEstateBanners(
  objects: Container,
  list: readonly Estate[],
  houseId: string,
  frameOf: FrameOf = () => IDENTITY,
) {
  const { inset } = ESTATE_LOOK.banner;
  for (const estate of list) {
    const front = estate.cells.toSorted((a, b) => b.x + b.y - (a.x + a.y) || b.x - a.x)[0];
    if (!front) continue;
    const g = new Graphics();
    g.eventMode = "none";
    g.zIndex = depth(front.x, front.y) + 0.9;
    const at = framed(frameOf(front.x, front.y), front.x + 1 - inset, front.y + 1 - inset);
    drawBanner(g, at.x, at.y, ownerArms(estate.owner, houseId));
    objects.addChild(g);
  }
}

/** The colour of a domain on the map: its owner's field, the city's blue for shared buildings. */
function domainColor(owner: string, houseId: string): number {
  return owner === "city" ? colors.shared : TINCTURES[ownerArms(owner, houseId).field];
}

/**
 * The map coloured by domains: every owned plot tinted in its owner's colour (the field of its arms), outlined
 * where the domain ends, plots with shared buildings in the city's blue, and each house's name over its largest
 * estate.
 */
export function drawDomains(
  layer: Graphics,
  labels: Container,
  city: CityView,
  houseId: string,
  frameOf: FrameOf = () => IDENTITY,
) {
  const shared = new Set(city.buildings.filter((b) => b.ownerHouseId === null && !b.npcHouseId).map((b) => b.plotId));
  const ownerAt = new Map<string, string>();
  for (const p of city.plots) {
    const owner = plotOwner(p) ?? (shared.has(p.id) ? "city" : null);
    if (owner) ownerAt.set(`${p.x},${p.y}`, owner);
  }
  for (const p of city.plots) {
    const owner = ownerAt.get(`${p.x},${p.y}`);
    if (!owner) continue;
    const color = domainColor(owner, houseId);
    const frame = frameOf(p.x, p.y);
    layer.poly(framedDiamond(frame, p.x, p.y)).fill({ color, alpha: 0.42 });
    // The domain's border: every side towards another owner or nobody.
    for (const [dx, dy, ax, ay, bx, by] of [
      [0, -1, 0, 0, 1, 0],
      [1, 0, 1, 0, 1, 1],
      [0, 1, 0, 1, 1, 1],
      [-1, 0, 0, 0, 0, 1],
    ] as const) {
      // A border also where a lane parts the domain: the neighbour stands in another frame.
      const nx = p.x + dx;
      const ny = p.y + dy;
      if (ownerAt.get(`${nx},${ny}`) === owner && frameOf(nx, ny) === frame) continue;
      const fa = framed(frame, p.x + ax, p.y + ay);
      const fb = framed(frame, p.x + bx, p.y + by);
      const a = toScreen(fa.x, fa.y);
      const b = toScreen(fb.x, fb.y);
      layer.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 3.5, color: shade(color, 0.7), alpha: 1 });
    }
  }
  // Each house's and NPC house's name over the middle of its largest group of plots.
  const names = new Map<string, string>([
    ...city.houses.map((h) => [`h:${h.id}`, h.name] as const),
    ...city.npcs.map((n) => [`n:${n.id}`, n.name] as const),
  ]);
  const groups = new Map<string, { x: number; y: number }[]>();
  for (const estate of cityEstates(city)) {
    const best = groups.get(estate.owner);
    if (!best || best.length < estate.cells.length) groups.set(estate.owner, estate.cells);
  }
  for (const p of city.plots) {
    const owner = plotOwner(p);
    if (owner && !groups.has(owner)) groups.set(owner, [{ x: p.x, y: p.y }]);
  }
  for (const [owner, cells] of groups) {
    const name = names.get(owner);
    if (!name) continue;
    const cx = cells.reduce((s, c) => s + c.x + 0.5, 0) / cells.length;
    const cy = cells.reduce((s, c) => s + c.y + 0.5, 0) / cells.length;
    const first = cells[0];
    const c = framed(first ? frameOf(first.x, first.y) : IDENTITY, cx, cy);
    const at = toScreen(c.x, c.y, undefined, 0.9);
    const text = new Text({
      text: name,
      style: { fontFamily: "Rubik Variable, Rubik, sans-serif", fontSize: 13, fontWeight: "600", fill: colors.card, stroke: { color: colors.text, width: 3 } },
    });
    text.anchor.set(0.5);
    text.position.set(at.x, at.y);
    text.eventMode = "none";
    labels.addChild(text);
  }
}
