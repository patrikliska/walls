/**
 * Estates on the city map (M8): neighbouring plots of one owner drawn as one estate, with one yard. Pure geometry
 * on the grid, no PixiJS, so it can be unit tested. Visual only: the rules know nothing of estates.
 */
import type { PlotKind } from "@hradby/rules";
import type { Point } from "./iso.ts";

export interface EstatePlot {
  id: string;
  x: number;
  y: number;
  kind: PlotKind;
  /** Who owns it: a house's or an NPC house's id with a prefix, null for nobody. */
  owner: string | null;
  /** The block it stands in (M9); plots in different blocks never make one estate, a lane runs between them. */
  block?: number;
}

export type Side = "north" | "east" | "south" | "west";

/** One side of one cell on the estate's edge, as a segment on the grid, already inset into the estate. */
export interface FenceEdge {
  cell: { x: number; y: number };
  side: Side;
  from: Point;
  to: Point;
}

export interface Estate {
  owner: string;
  kind: PlotKind;
  cells: { x: number; y: number; plotId: string }[];
  /** The edge of the yard, cell by cell. */
  edges: FenceEdge[];
  /** Closed outlines of the yard; outer ones run one way, holes (foreign plots inside) the other. */
  outlines: Point[][];
}

/** How far the yard stays inside the estate's outer plot edges, in cells. */
export const ESTATE_INSET = 0.07;

const key = (x: number, y: number) => `${x},${y}`;

/** The outward step of each side, and the direction its fence runs in (with the estate on its left). */
const SIDES: Record<Side, { out: [number, number]; along: [number, number] }> = {
  north: { out: [0, -1], along: [-1, 0] },
  east: { out: [1, 0], along: [0, -1] },
  south: { out: [0, 1], along: [1, 0] },
  west: { out: [-1, 0], along: [0, 1] },
};

/**
 * Plots of one owner and kind that touch along a side (in one block), grouped; only groups of two or more make an
 * estate.
 */
function components(plots: readonly EstatePlot[]): EstatePlot[][] {
  const at = new Map(plots.filter((p) => p.owner !== null).map((p) => [key(p.x, p.y), p]));
  const seen = new Set<string>();
  const groups: EstatePlot[][] = [];
  for (const start of at.values()) {
    if (seen.has(key(start.x, start.y))) continue;
    const group: EstatePlot[] = [];
    const queue = [start];
    seen.add(key(start.x, start.y));
    while (queue.length > 0) {
      const p = queue.shift();
      if (!p) break;
      group.push(p);
      for (const { out } of Object.values(SIDES)) {
        const n = at.get(key(p.x + out[0], p.y + out[1]));
        if (n && !seen.has(key(n.x, n.y)) && n.owner === p.owner && n.kind === p.kind && n.block === p.block) {
          seen.add(key(n.x, n.y));
          queue.push(n);
        }
      }
    }
    if (group.length >= 2) groups.push(group.toSorted((a, b) => a.y - b.y || a.x - b.x));
  }
  return groups;
}

/**
 * The fence edges of one estate: every side of a cell that faces outside, moved `inset` into the estate. Where
 * the outline turns outwards (a convex corner) an edge stops `inset` short of the corner, where it turns inwards
 * (a concave corner) it reaches `inset` beyond it, so neighbouring edges always meet.
 */
function fenceEdges(cells: ReadonlySet<string>, list: readonly { x: number; y: number }[], inset: number): FenceEdge[] {
  const has = (x: number, y: number) => cells.has(key(x, y));
  const edges: FenceEdge[] = [];
  for (const c of list) {
    for (const [side, { out, along }] of Object.entries(SIDES) as [Side, (typeof SIDES)[Side]][]) {
      if (has(c.x + out[0], c.y + out[1])) continue;
      // The edge's line, inset towards the cell's middle.
      const mid = { x: c.x + 0.5 + out[0] * (0.5 - inset), y: c.y + 0.5 + out[1] * (0.5 - inset) };
      const ends = [-1, 1].map((dir) => {
        // Along the edge: the neighbour cell in that direction, and the one beyond it outside.
        const nx = c.x + along[0] * dir;
        const ny = c.y + along[1] * dir;
        const reach = !has(nx, ny) ? 0.5 - inset : has(nx + out[0], ny + out[1]) ? 0.5 + inset : 0.5;
        return { x: mid.x + along[0] * dir * reach, y: mid.y + along[1] * dir * reach };
      });
      const [from, to] = ends as [Point, Point];
      edges.push({ cell: { x: c.x, y: c.y }, side, from, to });
    }
  }
  return edges;
}

/** Chains the fence edges into closed outlines (each edge runs with the estate on its left). */
function outlines(edges: readonly FenceEdge[]): Point[][] {
  const round = (p: Point) => `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)}`;
  const byStart = new Map<string, FenceEdge[]>();
  for (const e of edges) byStart.set(round(e.from), [...(byStart.get(round(e.from)) ?? []), e]);
  const used = new Set<FenceEdge>();
  const loops: Point[][] = [];
  for (const first of edges) {
    if (used.has(first)) continue;
    const loop: Point[] = [];
    let edge: FenceEdge | undefined = first;
    while (edge && !used.has(edge)) {
      used.add(edge);
      loop.push(edge.from);
      edge = (byStart.get(round(edge.to)) ?? []).find((e) => !used.has(e));
    }
    // Drop the points where the outline runs straight on.
    loops.push(
      loop.filter((p, i) => {
        const a = loop[(i + loop.length - 1) % loop.length] ?? p;
        const b = loop[(i + 1) % loop.length] ?? p;
        return Math.abs((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)) > 1e-9;
      }),
    );
  }
  return loops;
}

/** Twice the signed area of a closed outline; outer outlines and holes have opposite signs. */
export function signedArea(loop: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    if (a && b) sum += a.x * b.y - b.x * a.y;
  }
  return sum;
}

/** Every estate on the map: groups of two or more neighbouring plots of one owner and kind. */
export function estates(plots: readonly EstatePlot[], inset = ESTATE_INSET): Estate[] {
  return components(plots).map((group) => {
    const cells = new Set(group.map((p) => key(p.x, p.y)));
    const edges = fenceEdges(cells, group, inset);
    return {
      owner: group[0]?.owner ?? "",
      kind: group[0]?.kind ?? "city",
      cells: group.map((p) => ({ x: p.x, y: p.y, plotId: p.id })),
      edges,
      outlines: outlines(edges),
    };
  });
}
