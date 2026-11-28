/**
 * Isometric projection for the city map. Pure geometry, no PixiJS, so it can be unit tested.
 * A cell (x, y) is a diamond; its corners are top (x, y), right (x+1, y), bottom (x+1, y+1), left (x, y+1).
 */

export interface IsoMetrics {
  /** Width of a cell's diamond in pixels. */
  tileW: number;
  /** Height of a cell's diamond in pixels (half the width for classic 2:1 isometry). */
  tileH: number;
  /** Pixels per unit of building height. */
  unitH: number;
}

export const METRICS: IsoMetrics = { tileW: 64, tileH: 32, unitH: 32 };

export interface Point {
  x: number;
  y: number;
}

/** Screen position of a grid point (cell corner coordinates), lifted by `height` units. */
export function toScreen(gx: number, gy: number, m: IsoMetrics = METRICS, height = 0): Point {
  return { x: ((gx - gy) * m.tileW) / 2, y: ((gx + gy) * m.tileH) / 2 - height * m.unitH };
}

/** Grid coordinates (fractional) of a screen point on the ground. */
export function toGrid(sx: number, sy: number, m: IsoMetrics = METRICS): Point {
  const a = sx / (m.tileW / 2);
  const b = sy / (m.tileH / 2);
  return { x: (a + b) / 2, y: (b - a) / 2 };
}

/** Flat list [x0, y0, x1, y1, ...] for PixiJS polygons. */
function flat(points: Point[]): number[] {
  return points.flatMap((p) => [p.x, p.y]);
}

/** The diamond of a cell, shrunk by `inset` (0..0.5) on every side, lifted by `height`. */
export function diamond(x: number, y: number, inset = 0, height = 0, m: IsoMetrics = METRICS): number[] {
  return flat([
    toScreen(x + inset, y + inset, m, height),
    toScreen(x + 1 - inset, y + inset, m, height),
    toScreen(x + 1 - inset, y + 1 - inset, m, height),
    toScreen(x + inset, y + 1 - inset, m, height),
  ]);
}

export interface BoxFaces {
  top: number[];
  /** The face towards the viewer's left (along the cell's y edge). */
  left: number[];
  /** The face towards the viewer's right (along the cell's x edge). */
  right: number[];
}

/** A rectangle on the grid, from corner (x0, y0) to corner (x1, y1). */
export interface Footprint {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The three visible faces of an upright block on any footprint, from `base` up to `height` units. */
export function prism(f: Footprint, height: number, base = 0, m: IsoMetrics = METRICS): BoxFaces {
  const { x0, y0, x1, y1 } = f;
  return {
    top: flat([toScreen(x0, y0, m, height), toScreen(x1, y0, m, height), toScreen(x1, y1, m, height), toScreen(x0, y1, m, height)]),
    left: flat([toScreen(x0, y1, m, height), toScreen(x1, y1, m, height), toScreen(x1, y1, m, base), toScreen(x0, y1, m, base)]),
    right: flat([toScreen(x1, y0, m, height), toScreen(x1, y1, m, height), toScreen(x1, y1, m, base), toScreen(x1, y0, m, base)]),
  };
}

/** The three visible faces of a box on a cell, from `base` up to `height` units. */
export function box(x: number, y: number, inset: number, height: number, m: IsoMetrics = METRICS, base = 0): BoxFaces {
  return prism({ x0: x + inset, y0: y + inset, x1: x + 1 - inset, y1: y + 1 - inset }, height, base, m);
}

/** The outline of a grid rectangle on the ground, e.g. a street or the square. */
export function area(f: Footprint, m: IsoMetrics = METRICS): number[] {
  return prism(f, 0, 0, m).top;
}

/** An affine map from texture pixels (u, v) to the screen, as PixiJS takes it: x = a·u + c·v + tx, y = b·u + d·v + ty. */
export interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

/** Lays a square texture of `size` pixels flat on the ground, one copy covering `cells` × `cells` cells. */
export function groundTexture(size: number, cells: number, m: IsoMetrics = METRICS): Affine {
  const k = cells / size;
  return { a: (k * m.tileW) / 2, b: (k * m.tileH) / 2, c: (-k * m.tileW) / 2, d: (k * m.tileH) / 2, tx: 0, ty: 0 };
}

/**
 * The mapping that puts image points `a` and `b` on screen points `p` and `q`, keeping vertical lines vertical and
 * the image's height unstretched: a uniform scale (mirrored when q lies left of p) plus whatever slight vertical
 * shear the painting needs to lie at the exact isometric slope.
 */
export function spriteBetween(a: Point, b: Point, p: Point, q: Point): Affine {
  const du = b.x - a.x;
  const sx = (q.x - p.x) / du;
  const d = Math.abs(sx);
  const sy = (q.y - p.y - d * (b.y - a.y)) / du;
  return { a: sx, b: sy, c: 0, d, tx: p.x - sx * a.x, ty: p.y - sy * a.x - d * a.y };
}

/**
 * Lays a texture flat on the ground through a mapping from texture pixels (u, v) to grid points:
 * grid = origin + u·along + v·across. Returns the texture-to-screen matrix.
 */
export function groundMapping(origin: Point, along: Point, across: Point, m: IsoMetrics = METRICS): Affine {
  const hw = m.tileW / 2;
  const hh = m.tileH / 2;
  return {
    a: hw * (along.x - along.y),
    b: hh * (along.x + along.y),
    c: hw * (across.x - across.y),
    d: hh * (across.x + across.y),
    tx: hw * (origin.x - origin.y),
    ty: hh * (origin.x + origin.y),
  };
}

/**
 * Stands a seamless wall tile (its foot level, at row `footV` of an image `textureHeight` pixels tall) upright along
 * a wall running along the x axis, or mirrored along the y axis, repeating sideways. The tile's foot at u = 0 lands
 * on `origin`, and the whole image is `height` map units tall on screen, `stretch` times taller than wide.
 * Every pixel step along the tile drops half a pixel, the isometric slope.
 */
export function wallTexture(
  alongX: boolean,
  origin: Point,
  textureHeight: number,
  footV: number,
  height: number,
  stretch: number,
  m: IsoMetrics = METRICS,
): Affine {
  const d = (height * m.unitH) / textureHeight;
  const across = d / stretch;
  const b = (across * m.tileH) / m.tileW;
  return { a: alongX ? across : -across, b, c: 0, d, tx: origin.x, ty: origin.y - d * footV };
}

/** How many tile pixels one cell of wall takes up. */
export function wallTileCell(t: Affine, m: IsoMetrics = METRICS): number {
  return m.tileW / 2 / Math.abs(t.a);
}

export interface RoofFaces {
  /** Visible slope towards the viewer's left. */
  left: number[];
  /** Visible slope towards the viewer's right. */
  right: number[];
  /** The triangular gable on the right face. */
  gable: number[];
  /** Ridge line from one end to the other. */
  ridge: [Point, Point];
}

/**
 * A pitched roof on top of a box of height `wallHeight`, ridge running along the cell's x axis,
 * rising `roofHeight` units above the walls.
 */
export function roof(
  x: number,
  y: number,
  inset: number,
  wallHeight: number,
  roofHeight: number,
  m: IsoMetrics = METRICS,
): RoofFaces {
  const x0 = x + inset;
  const y0 = y + inset;
  const x1 = x + 1 - inset;
  const y1 = y + 1 - inset;
  const ym = (y0 + y1) / 2;
  const top = wallHeight + roofHeight;
  const ridgeStart = toScreen(x0, ym, m, top);
  const ridgeEnd = toScreen(x1, ym, m, top);
  return {
    left: flat([ridgeStart, ridgeEnd, toScreen(x1, y1, m, wallHeight), toScreen(x0, y1, m, wallHeight)]),
    right: flat([ridgeStart, ridgeEnd, toScreen(x1, y0, m, wallHeight), toScreen(x0, y0, m, wallHeight)]),
    gable: flat([toScreen(x1, y0, m, wallHeight), ridgeEnd, toScreen(x1, y1, m, wallHeight)]),
    ridge: [ridgeStart, ridgeEnd],
  };
}

/** The outline of everything drawn on a cell up to `height`, used as its click area. */
export function silhouette(x: number, y: number, height: number, m: IsoMetrics = METRICS): number[] {
  if (height <= 0) return diamond(x, y, 0, 0, m);
  return flat([
    toScreen(x, y, m, height),
    toScreen(x + 1, y, m, height),
    toScreen(x + 1, y, m),
    toScreen(x + 1, y + 1, m),
    toScreen(x, y + 1, m),
    toScreen(x, y + 1, m, height),
  ]);
}

/** Drawing order: cells further back (smaller x + y) first. */
export function depth(x: number, y: number): number {
  return x + y;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Screen bounds of a square map of `size` cells, with room for objects up to `maxHeight` units. */
export function mapBounds(size: number, maxHeight: number, m: IsoMetrics = METRICS): Bounds {
  const top = toScreen(0, 0, m, maxHeight);
  const right = toScreen(size, 0, m);
  const bottom = toScreen(size, size, m);
  const left = toScreen(0, size, m);
  return { minX: left.x, maxX: right.x, minY: top.y, maxY: bottom.y };
}

/** Scale and offset that fit `bounds` into a viewport with `padding` pixels around. */
export function fit(bounds: Bounds, width: number, height: number, padding = 12): { scale: number; x: number; y: number } {
  const scale = Math.min(
    (width - 2 * padding) / (bounds.maxX - bounds.minX),
    (height - 2 * padding) / (bounds.maxY - bounds.minY),
  );
  return {
    scale,
    x: (width - (bounds.maxX - bounds.minX) * scale) / 2 - bounds.minX * scale,
    y: (height - (bounds.maxY - bounds.minY) * scale) / 2 - bounds.minY * scale,
  };
}

/** New offset after zooming by `factor` around the screen point (px, py), keeping that point fixed. */
export function zoomAt(
  camera: { scale: number; x: number; y: number },
  factor: number,
  px: number,
  py: number,
  limits: { min: number; max: number },
): { scale: number; x: number; y: number } {
  const scale = Math.min(limits.max, Math.max(limits.min, camera.scale * factor));
  const applied = scale / camera.scale;
  return { scale, x: px - (px - camera.x) * applied, y: py - (py - camera.y) * applied };
}
