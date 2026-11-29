/**
 * Where the map puts its scenery: the forest around the city, small things on empty plots and reeds along the
 * moat. Pure and deterministic, so the scenery stays put between redraws and on every device. Display only.
 */

export const DECOR_KINDS = [
  "tree-1",
  "tree-2",
  "tree-3",
  "pine-1",
  "pine-2",
  "bush-1",
  "bush-2",
  "rock-1",
  "flowers-1",
  "construction",
  "fountain",
  "stall",
  "lamp",
] as const;
export type DecorKind = (typeof DECOR_KINDS)[number];

/** One piece of scenery standing at grid point (x, y). */
export interface Decor {
  kind: DecorKind;
  x: number;
  y: number;
  /** Size relative to the kind's usual size. */
  scale: number;
  /** Drawn mirrored, for variety. */
  flip: boolean;
}

/** A number in [0, 1) that depends only on its inputs. */
export function hash(x: number, y: number, salt: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(salt | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function pick<T>(items: readonly T[], r: number): T {
  return items[Math.min(items.length - 1, Math.floor(r * items.length))] as T;
}

const FOREST: readonly DecorKind[] = ["tree-1", "tree-2", "pine-1", "pine-2", "pine-1", "tree-1"];
const PINES: readonly DecorKind[] = ["pine-1", "pine-2", "pine-1"];
const LEAFY: readonly DecorKind[] = ["tree-1", "tree-2", "tree-1", "tree-2", "tree-1", "tree-2", "tree-1", "tree-3"];
const MEADOW: readonly DecorKind[] = ["bush-1", "bush-2", "rock-1", "flowers-1", "flowers-1", "bush-1"];

/** Smooth noise in [0, 1): random values on a grid `cell` cells apart, blended in between. */
function noise(x: number, y: number, cell: number, salt: number): number {
  const gx = Math.floor(x / cell);
  const gy = Math.floor(y / cell);
  const fx = x / cell - gx;
  const fy = y / cell - gy;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const sx = smooth(fx);
  const sy = smooth(fy);
  const top = hash(gx, gy, salt) * (1 - sx) + hash(gx + 1, gy, salt) * sx;
  const bottom = hash(gx, gy + 1, salt) * (1 - sx) + hash(gx + 1, gy + 1, salt) * sx;
  return top * (1 - sy) + bottom * sy;
}
const GARDEN: readonly DecorKind[] = ["flowers-1", "bush-2", "bush-1"];

/**
 * The forest around a map of `size` cells, `belt` cells deep: sparse at the edge of the map, dense further out,
 * leaving the roads that lead away from the gates (`roads`: the cells where x or y lies in a road) clear.
 */
export function forest(size: number, belt: number, onRoad: (x: number, y: number) => boolean): Decor[] {
  const trees: Decor[] = [];
  for (let y = -belt; y < size + belt; y++) {
    for (let x = -belt; x < size + belt; x++) {
      const outside = Math.max(-x, -y, x - size + 1, y - size + 1);
      if (outside <= 0 || onRoad(x, y)) continue;
      // Big trees, so fewer of them: a forest of readable crowns rather than a carpet, with clearings in it
      // and groves of mostly one kind of tree.
      const clearing = noise(x, y, 5, 7);
      const density = Math.min(0.85, 0.22 + 0.14 * outside) * Math.min(1, Math.max(0, (clearing - 0.12) * 2));
      const grove = noise(x, y, 6, 9) < 0.5 ? PINES : LEAFY;
      // Clearings are meadows with a bush or a rock here and there.
      if (density < 0.3 && hash(x, y, 13) < 0.12) {
        trees.push({
          kind: pick(MEADOW, hash(x, y, 14)),
          x: x + 0.2 + 0.6 * hash(x, y, 15),
          y: y + 0.2 + 0.6 * hash(x, y, 16),
          scale: 1 + 0.4 * hash(x, y, 17),
          flip: hash(x, y, 18) < 0.5,
        });
      }
      for (let i = 0; i < 2; i++) {
        if (hash(x, y, 11 + i) >= density * (i === 0 ? 1 : 0.35)) continue;
        trees.push({
          kind: pick(hash(x, y, 27 + i) < 0.75 ? grove : FOREST, hash(x, y, 21 + i)),
          x: x + 0.2 + 0.6 * hash(x, y, 31 + i),
          y: y + 0.2 + 0.6 * hash(x, y, 41 + i),
          // Smaller trees at the forest's edge, the big ones deeper in.
          scale: Math.min(1, 0.6 + 0.1 * outside) * (0.85 + 0.35 * hash(x, y, 51 + i)),
          flip: hash(x, y, 61 + i) < 0.5,
        });
      }
    }
  }
  return trees;
}

/** How a building or decor on a plot shifts (in cells) and shrinks so it keeps off the moat. */
export interface Clearance {
  dx: number;
  dy: number;
  scale: number;
}

const NO_CLEARANCE: Clearance = { dx: 0, dy: 0, scale: 1 };

/**
 * Plots in the row just outside the walls reach into the moat. What stands on them is pushed `push` cells away
 * from the walls and shrunk to `scale`, so it stands on the bank rather than in the water or before a gate's feet.
 * `inner` is the walled area; the wall ring is the cells just around it.
 */
export function moatClearance(
  x: number,
  y: number,
  inner: { x: number; y: number; w: number; h: number },
  push: number,
  scale: number,
): Clearance {
  const near = inner.x - 1;
  const far = inner.x + inner.w;
  const within = (k: number) => k >= near - 1 && k <= far + 1;
  if (!within(x) || !within(y)) return NO_CLEARANCE;
  const dx = x === near - 1 ? -push : x === far + 1 ? push : 0;
  const dy = y === near - 1 ? -push : y === far + 1 ? push : 0;
  return dx === 0 && dy === 0 ? NO_CLEARANCE : { dx, dy, scale };
}

/** Market stalls and lanterns around the square, with the fountain in its middle. */
export function squareDecor(square: { x: number; y: number; w: number; h: number }): Decor[] {
  const { x, y, w, h } = square;
  const at = (kind: DecorKind, dx: number, dy: number, flip = false): Decor => ({
    kind,
    x: x + dx,
    y: y + dy,
    scale: 1,
    flip,
  });
  return [
    at("fountain", w / 2, h / 2),
    // In the side and front corners only: stalls at the back would hide the buildings behind the square.
    at("stall", 0.6, h - 1.4),
    at("stall", w - 1.4, 0.6, true),
    at("stall", w - 0.7, h - 1.5, true),
    at("stall", w - 1.5, h - 0.7),
    at("lamp", 0.35, 0.35),
    at("lamp", w - 0.35, 0.35),
    at("lamp", 0.35, h - 0.35),
    at("lamp", w - 0.35, h - 0.35),
  ];
}

/**
 * Garden things in the yard of a building on plot (x, y) whose footprint is `width` cells wide, centred on the
 * plot as in buildingFoot: a bush or flowers in the plot's left and right corners (the ones the building does
 * not hide), only where the footprint leaves at least `room` cells between it and the decor. Never on fields.
 */
export function yardDecor(x: number, y: number, width: number, back: number, room = 0.08): Decor[] {
  const out: Decor[] = [];
  const lo = 0.5 - back - width / 2;
  const hi = 0.5 - back + width / 2;
  // The left corner is low x, high y; the right corner high x, low y.
  const corners = [
    [0.14, 0.86],
    [0.86, 0.14],
  ] as const;
  corners.forEach(([cx, cy], i) => {
    const clear = cx < lo - room || cx > hi + room || cy < lo - room || cy > hi + room;
    if (!clear || hash(x, y, 121 + i) < 0.25) return;
    out.push({
      kind: pick(GARDEN, hash(x, y, 131 + i)),
      x: x + cx,
      y: y + cy,
      scale: 0.75 + 0.3 * hash(x, y, 141 + i),
      flip: hash(x, y, 151 + i) < 0.5,
    });
  });
  return out;
}

/** Small things on an empty plot, more of them outside the walls than in the town. */
export function plotDecor(x: number, y: number, rural: boolean): Decor[] {
  const chance = rural ? 0.45 : 0.12;
  if (hash(x, y, 71) >= chance) return [];
  const kinds = rural ? MEADOW : GARDEN;
  const count = rural && hash(x, y, 72) < 0.35 ? 2 : 1;
  return Array.from({ length: count }, (_, i) => ({
    kind: pick(kinds, hash(x, y, 73 + i)),
    x: x + 0.2 + 0.6 * hash(x, y, 81 + i),
    y: y + 0.2 + 0.6 * hash(x, y, 91 + i),
    scale: 0.8 + 0.3 * hash(x, y, 101 + i),
    flip: hash(x, y, 111 + i) < 0.5,
  }));
}
