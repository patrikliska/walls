/**
 * City blocks (M9): in the blocks layout the plots stand in blocks separated by narrow lanes that run along the
 * blocks' shared edges. The lanes take no plots; each block is drawn a little smaller towards its middle instead
 * (its frame), so the lanes have room between them. Pure geometry, no PixiJS, so it can be unit tested.
 * Display only: the rules know the blocks, not the lanes.
 */
import type { Rect } from "@hradby/rules";
import { toScreen, type Point } from "./iso.ts";
import { hash, type Decor } from "./scenery.ts";

/** A lane along a shared edge of blocks: along the x axis on the grid line y = `line`, or along y on x = `line`. */
export interface Lane {
  alongX: boolean;
  line: number;
  from: number;
  to: number;
}

/** How the cells of a block are drawn: grid point p goes to s·p + (ox, oy). */
export interface Frame {
  s: number;
  ox: number;
  oy: number;
}

export const IDENTITY: Frame = { s: 1, ox: 0, oy: 0 };

export function framed(f: Frame, x: number, y: number): Point {
  return { x: f.s * x + f.ox, y: f.s * y + f.oy };
}

/** Joins segments on one line that touch or overlap. */
function merge(lanes: Lane[]): Lane[] {
  const out: Lane[] = [];
  for (const lane of lanes.toSorted((a, b) => Number(a.alongX) - Number(b.alongX) || a.line - b.line || a.from - b.from)) {
    const last = out.at(-1);
    if (last && last.alongX === lane.alongX && last.line === lane.line && lane.from <= last.to) {
      last.to = Math.max(last.to, lane.to);
    } else out.push({ ...lane });
  }
  return out;
}

/** The lanes between blocks: one along every edge two blocks share, joined into straight runs. */
export function blockLanes(blocks: readonly Rect[]): Lane[] {
  const lanes: Lane[] = [];
  for (const a of blocks) {
    for (const b of blocks) {
      // b to the east of a, or to the south, sharing some length of a's edge.
      if (a.x + a.w === b.x) {
        const from = Math.max(a.y, b.y);
        const to = Math.min(a.y + a.h, b.y + b.h);
        if (from < to) lanes.push({ alongX: false, line: b.x, from, to });
      }
      if (a.y + a.h === b.y) {
        const from = Math.max(a.x, b.x);
        const to = Math.min(a.x + a.w, b.x + b.w);
        if (from < to) lanes.push({ alongX: true, line: b.y, from, to });
      }
    }
  }
  return merge(lanes);
}

/**
 * Each block's frame: the block shrunk evenly so a lane `width` cells wide fits along every edge it shares with
 * another block, the same scale for every block (so buildings of one level are of one size everywhere), centred
 * in the room its lanes leave.
 */
export function blockFrames(blocks: readonly Rect[], width: number): Frame[] {
  const half = width / 2;
  const lanes = blockLanes(blocks);
  const onLane = (alongX: boolean, line: number, from: number, to: number) =>
    lanes.some((l) => l.alongX === alongX && l.line === line && l.from < to && l.to > from);
  return blocks.map((b) => {
    const s = (b.w - width) / b.w;
    const axis = (start: number, size: number, alongX: boolean, from: number, to: number) => {
      const lo = onLane(alongX, start, from, to) ? half : 0;
      const hi = onLane(alongX, start + size, from, to) ? half : 0;
      const room = size - lo - hi;
      const first = start + lo + (room - size * s) / 2;
      return first - s * start;
    };
    return {
      s,
      ox: axis(b.x, b.w, false, b.y, b.y + b.h),
      oy: axis(b.y, b.h, true, b.x, b.x + b.w),
    };
  });
}

/** The grid strip a lane is paved on, `width` cells wide. */
export function laneStrip(lane: Lane, width: number): { x0: number; y0: number; x1: number; y1: number } {
  const half = width / 2;
  return lane.alongX
    ? { x0: lane.from, x1: lane.to, y0: lane.line - half, y1: lane.line + half }
    : { x0: lane.line - half, x1: lane.line + half, y0: lane.from, y1: lane.to };
}

/** Where two lanes cross. */
export function laneCrossings(lanes: readonly Lane[]): Point[] {
  const points: Point[] = [];
  for (const a of lanes) {
    if (!a.alongX) continue;
    for (const b of lanes) {
      if (b.alongX) continue;
      if (b.line > a.from && b.line < a.to && a.line > b.from && a.line < b.to) points.push({ x: b.line, y: a.line });
    }
  }
  return points;
}

/**
 * The lanes' lanterns and trees: at every crossing a small tree or a lantern (by turns, from a hash), and a
 * lantern where a lane opens into a street (`street` tells whether a grid point lies on one). Placed off the
 * lanes' middle so they do not block the way.
 */
export function laneDecor(lanes: readonly Lane[], width: number, street: (x: number, y: number) => boolean): Decor[] {
  const out: Decor[] = [];
  const side = width / 2 + 0.02;
  for (const p of laneCrossings(lanes)) {
    const tree = hash(p.x, p.y, 301) < 0.5;
    out.push(
      tree
        ? { kind: hash(p.x, p.y, 302) < 0.5 ? "tree-1" : "tree-2", x: p.x, y: p.y, scale: 0.48, flip: hash(p.x, p.y, 303) < 0.5 }
        : { kind: "lamp", x: p.x + side, y: p.y + side, scale: 1, flip: false },
    );
  }
  for (const lane of lanes) {
    for (const end of [lane.from, lane.to]) {
      const outward = end === lane.from ? -0.5 : 0.5;
      const at = lane.alongX ? { x: end + outward, y: lane.line } : { x: lane.line, y: end + outward };
      if (!street(at.x, at.y)) continue;
      const inward = end === lane.from ? 0.12 : -0.12;
      out.push({
        kind: "lamp",
        x: lane.alongX ? end + inward : lane.line + side,
        y: lane.alongX ? lane.line + side : end + inward,
        scale: 1,
        flip: false,
      });
    }
  }
  return out;
}

/** The diamond of cell (x, y) as its frame draws it, shrunk by `inset` on every side, as a flat list for PixiJS. */
export function framedDiamond(f: Frame, x: number, y: number, inset = 0): number[] {
  return [
    [x + inset, y + inset],
    [x + 1 - inset, y + inset],
    [x + 1 - inset, y + 1 - inset],
    [x + inset, y + 1 - inset],
  ].flatMap(([gx = 0, gy = 0]) => {
    const p = framed(f, gx, gy);
    const s = toScreen(p.x, p.y);
    return [s.x, s.y];
  });
}

/** The frame of every cell of a layout: its block's frame, or none outside the blocks. */
export function frameLookup(layout: { blocks: readonly Rect[] }, width: number): (x: number, y: number) => Frame {
  const frames = blockFrames(layout.blocks, width);
  return (x, y) => {
    const i = layout.blocks.findIndex((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
    return frames[i] ?? IDENTITY;
  };
}
