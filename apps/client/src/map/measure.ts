import type { Point } from "./iso.ts";

/**
 * Where a gatehouse image stands on the ground: the bottom corners of the front faces of its two towers. The
 * left one is the left tower's front left corner, the right one the right tower's front right corner, which is
 * the lowest point of the whole image (the nearest to the viewer). The map puts these two points exactly on the
 * grid, so the gate's size and position follow from the image itself rather than from numbers tuned by eye.
 */
export interface GateFeet {
  left: Point;
  right: Point;
}

/** Pixels above this alpha count as part of the sprite. */
const SOLID = 128;

/** Measures the feet of a gatehouse image from its RGBA pixels. */
export function gateFeet(data: ArrayLike<number>, width: number, height: number): GateFeet {
  // The lowest solid pixel of every column, -1 where the column is empty.
  const bottom = Array.from({ length: width }, (_, x) => {
    for (let y = height - 1; y >= 0; y--) if ((data[(y * width + x) * 4 + 3] ?? 0) > SOLID) return y;
    return -1;
  });
  // The right foot: the lowest point; where several columns share it, their middle.
  const lowest = Math.max(...bottom);
  const atLowest = bottom.flatMap((y, x) => (y === lowest ? [x] : []));
  const right = { x: atLowest.reduce((s, x) => s + x, 0) / atLowest.length, y: lowest };
  // The left foot: the leftmost column whose bottom lies on the ground line through the right foot (the front
  // faces run along the isometric slope). Roof eaves and banners overhang further left, but high above it.
  const ground = (x: number) => right.y - 0.5 * (right.x - x);
  const tolerance = 0.06 * height;
  const leftX = bottom.findIndex((y, x) => y >= 0 && y >= ground(x) - tolerance);
  const left = { x: Math.max(0, leftX), y: bottom[Math.max(0, leftX)] ?? right.y };
  return { left, right };
}
