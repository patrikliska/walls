import { BALANCE, type PlotKind } from "./balance.ts";

export const GATE_SIDES = ["north", "east", "south", "west"] as const;
export type GateSide = (typeof GATE_SIDES)[number];

/**
 * How a city is laid out. "classic": plots in one grid between the cross streets (worlds before M9). "blocks"
 * (M9): a larger walled area whose plots stand in blocks separated by narrow lanes.
 */
export const CITY_LAYOUT_KINDS = ["classic", "blocks"] as const;
export type CityLayoutKind = (typeof CITY_LAYOUT_KINDS)[number];

/** Districts are the four quarters: 0 north-west, 1 north-east, 2 south-east, 3 south-west. */
export type DistrictIndex = 0 | 1 | 2 | 3;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlotSpec {
  x: number;
  y: number;
  kind: PlotKind;
  district: DistrictIndex;
  /** Nearest gate; a siege through that gate reaches this plot first. */
  gate: GateSide;
}

export interface CityLayout {
  kind: CityLayoutKind;
  /** Side of the whole map in plots. */
  size: number;
  /** The area inside the walls. */
  inner: Rect;
  square: Rect;
  /** Streets inside the walls and roads outside them. */
  streets: Rect[];
  gates: { side: GateSide; rect: Rect }[];
  /**
   * The blocks of city plots ("blocks" layout only, empty otherwise). Neighbouring blocks touch: the lanes between
   * them run along their shared edges and take no plots. A block may hold cells of the square, which are no plots.
   */
  blocks: Rect[];
  plots: PlotSpec[];
}

export function inRect(x: number, y: number, r: Rect): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

/** The city plan of a layout kind. Pure: the same balance always gives the same layout. */
export function generateCityLayout(kind: CityLayoutKind = "classic"): CityLayout {
  const { streetWidth, squareSize, ruralBand } = BALANCE.city;
  const innerSize = kind === "blocks" ? BALANCE.city.blocks.innerSize : BALANCE.city.innerSize;
  const offset = ruralBand + 1; // rural band plus one cell of wall
  const size = innerSize + 2 * offset;
  const center = size / 2;

  const inner: Rect = { x: offset, y: offset, w: innerSize, h: innerSize };
  const streetStart = center - streetWidth / 2;
  const squareStart = center - squareSize / 2;
  const square: Rect = { x: squareStart, y: squareStart, w: squareSize, h: squareSize };

  const streets: Rect[] = [
    { x: streetStart, y: 0, w: streetWidth, h: size },
    { x: 0, y: streetStart, w: size, h: streetWidth },
  ];

  const wallNear = offset - 1;
  const wallFar = offset + innerSize;
  const gates: CityLayout["gates"] = [
    { side: "north", rect: { x: streetStart, y: wallNear, w: streetWidth, h: 1 } },
    { side: "east", rect: { x: wallFar, y: streetStart, w: 1, h: streetWidth } },
    { side: "south", rect: { x: streetStart, y: wallFar, w: streetWidth, h: 1 } },
    { side: "west", rect: { x: wallNear, y: streetStart, w: 1, h: streetWidth } },
  ];

  const blocks: Rect[] = [];
  if (kind === "blocks") {
    // Each quarter between the cross streets is cut into square blocks, counted from the walls inwards.
    const { blockSize } = BALANCE.city.blocks;
    const quarter = (innerSize - streetWidth) / 2;
    const starts = [offset, streetStart + streetWidth];
    for (const qy of starts) {
      for (const qx of starts) {
        for (let by = 0; by < quarter; by += blockSize) {
          for (let bx = 0; bx < quarter; bx += blockSize) blocks.push({ x: qx + bx, y: qy + by, w: blockSize, h: blockSize });
        }
      }
    }
  }

  const plots: PlotSpec[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (streets.some((s) => inRect(x, y, s)) || inRect(x, y, square)) continue;
      const insideWalls = inRect(x, y, inner);
      const onWall = !insideWalls && x >= wallNear && x <= wallFar && y >= wallNear && y <= wallFar;
      if (onWall) continue;

      const dx = x + 0.5 - center;
      const dy = y + 0.5 - center;
      const district = (dy < 0 ? (dx < 0 ? 0 : 1) : dx < 0 ? 3 : 2) as DistrictIndex;
      const gate: GateSide = Math.abs(dy) >= Math.abs(dx) ? (dy < 0 ? "north" : "south") : dx < 0 ? "west" : "east";
      plots.push({ x, y, kind: insideWalls ? "city" : "rural", district, gate });
    }
  }

  return { kind, size, inner, square, streets, gates, blocks, plots };
}

/** The index of the block holding cell (x, y), or -1 outside every block (and always in the classic layout). */
export function blockOf(layout: CityLayout, x: number, y: number): number {
  return layout.blocks.findIndex((b) => inRect(x, y, b));
}

/**
 * Picks the plots a new house starts with: city plots in its district closest to the square, and rural plots in
 * the same quarter closest to the walls. In the blocks layout the city plots lie in one block: the block nearest
 * the square with room for all of them. `taken` holds keys "x,y".
 */
export function pickStartingPlots(layout: CityLayout, district: DistrictIndex, taken: ReadonlySet<string>): PlotSpec[] {
  const center = layout.size / 2;
  const free = layout.plots.filter((p) => p.district === district && !taken.has(`${p.x},${p.y}`));
  const distance = (p: PlotSpec) => Math.max(Math.abs(p.x + 0.5 - center), Math.abs(p.y + 0.5 - center));
  const order = (a: PlotSpec, b: PlotSpec) => distance(a) - distance(b) || a.y - b.y || a.x - b.x;
  const { startingCityPlots, startingRuralPlots } = BALANCE.house;

  let city = free.filter((p) => p.kind === "city").toSorted(order);
  if (layout.blocks.length > 0) {
    const byBlock = new Map<number, PlotSpec[]>();
    for (const p of city) {
      const block = blockOf(layout, p.x, p.y);
      byBlock.set(block, [...(byBlock.get(block) ?? []), p]);
    }
    // Blocks in the order of their nearest free plot; the first one with room, else the plots nearest the square.
    const roomy = [...byBlock.values()].find((plots) => plots.length >= startingCityPlots);
    if (roomy) city = roomy;
  }
  const rural = free.filter((p) => p.kind === "rural").toSorted(order);
  return [...city.slice(0, startingCityPlots), ...rural.slice(0, startingRuralPlots)];
}
