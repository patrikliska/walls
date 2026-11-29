/**
 * Coats of arms (M8): every house bears arms worked out from its id, so the same house always shows the same arms,
 * on its banners on the map, beside its name in the panels and as its colour on the map of domains. Pure and
 * deterministic; display only, the rules know nothing of arms.
 *
 * Heraldry's own rule keeps every coat readable: a colour on a metal or a metal on a colour. The player's own house
 * bears red (gules) like its roofs, the city's blue (azure) belongs to the shared buildings, and nobody else gets
 * a red or blue field.
 */

export type Tincture = "or" | "argent" | "gules" | "azure" | "vert" | "sable" | "purpure" | "tenne";
export type Ordinary =
  | "pale"
  | "fess"
  | "bend"
  | "chevron"
  | "cross"
  | "saltire"
  | "quarterly"
  | "per_pale"
  | "per_fess"
  | "chief"
  | "bordure";

export interface Arms {
  field: Tincture;
  charge: Tincture;
  ordinary: Ordinary;
}

/** The painted shade of each tincture, warm and a little muted to sit in the map's art. */
export const TINCTURES: Record<Tincture, number> = {
  or: 0xd9a82e,
  argent: 0xeeeae0,
  gules: 0xc23b22,
  azure: 0x2f4a6b,
  vert: 0x4f8a3c,
  sable: 0x2e2c2a,
  purpure: 0x76508a,
  tenne: 0xc4702c,
};

const METALS: readonly Tincture[] = ["or", "argent"];
/** Fields of houses other than the viewer's: never red or blue, which mean "mine" and "the city's". */
const OTHER_FIELDS: readonly Tincture[] = ["vert", "sable", "purpure", "tenne", "or", "argent"];
const COLOURS_ON_METAL: readonly Tincture[] = ["vert", "sable", "purpure", "tenne", "gules", "azure"];
export const ORDINARIES: readonly Ordinary[] = [
  "pale",
  "fess",
  "bend",
  "chevron",
  "cross",
  "saltire",
  "quarterly",
  "per_pale",
  "per_fess",
  "chief",
  "bordure",
];

/** A small stable hash of a string (FNV-1a), the same on every device. */
export function hashString(text: string, salt = 0): number {
  let h = (2166136261 ^ salt) >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

const pick = <T,>(list: readonly T[], h: number): T => list[h % list.length] as T;

/**
 * The arms of a house. `own` gives the viewer's house its red field; an NPC house (`npc`) bears sable or argent,
 * the sober arms of the old families.
 */
export function armsOf(id: string, kind: "own" | "other" | "npc" = "other"): Arms {
  const field: Tincture =
    kind === "own" ? "gules" : kind === "npc" ? pick<Tincture>(["sable", "argent"], hashString(id, 1)) : pick(OTHER_FIELDS, hashString(id, 1));
  const metalField = METALS.includes(field);
  const charges = metalField ? COLOURS_ON_METAL.filter((t) => t !== field) : METALS;
  return { field, charge: pick(charges, hashString(id, 2)), ordinary: pick(ORDINARIES, hashString(id, 3)) };
}

export interface Point2 {
  x: number;
  y: number;
}

/** Clips a convex polygon to the unit square (Sutherland–Hodgman). */
function clipToSquare(poly: readonly Point2[]): Point2[] {
  const edges: [(p: Point2) => boolean, (a: Point2, b: Point2) => Point2][] = [
    [(p) => p.x >= 0, (a, b) => ({ x: 0, y: a.y + ((b.y - a.y) * (0 - a.x)) / (b.x - a.x) })],
    [(p) => p.x <= 1, (a, b) => ({ x: 1, y: a.y + ((b.y - a.y) * (1 - a.x)) / (b.x - a.x) })],
    [(p) => p.y >= 0, (a, b) => ({ x: a.x + ((b.x - a.x) * (0 - a.y)) / (b.y - a.y), y: 0 })],
    [(p) => p.y <= 1, (a, b) => ({ x: a.x + ((b.x - a.x) * (1 - a.y)) / (b.y - a.y), y: 1 })],
  ];
  let out = [...poly];
  for (const [inside, cross] of edges) {
    const input = out;
    out = [];
    input.forEach((p, i) => {
      const prev = input[(i + input.length - 1) % input.length] ?? p;
      if (inside(p)) {
        if (!inside(prev)) out.push(cross(prev, p));
        out.push(p);
      } else if (inside(prev)) out.push(cross(prev, p));
    });
  }
  return out;
}

const rect = (x0: number, y0: number, x1: number, y1: number): Point2[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

/** A band of half-width `w` along the line through `a` and `b`, long enough to cross the whole square. */
function band(a: Point2, b: Point2, w: number): Point2[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const nx = (-dy / len) * w;
  const ny = (dx / len) * w;
  const ex = (dx / len) * 2;
  const ey = (dy / len) * 2;
  return [
    { x: a.x - ex + nx, y: a.y - ey + ny },
    { x: b.x + ex + nx, y: b.y + ey + ny },
    { x: b.x + ex - nx, y: b.y + ey - ny },
    { x: a.x - ex - nx, y: a.y - ey - ny },
  ];
}

/**
 * The ordinary's shapes in the charge's tincture, as convex polygons inside the unit square (x to the right,
 * y down), to lay over the field. The bordure is a frame of four strips.
 */
export function ordinaryShapes(ordinary: Ordinary): Point2[][] {
  const w = 0.16;
  const shapes: Point2[][] = (() => {
    switch (ordinary) {
      case "pale":
        return [rect(0.5 - w, 0, 0.5 + w, 1)];
      case "fess":
        return [rect(0, 0.45 - w, 1, 0.45 + w)];
      case "bend":
        return [band({ x: 0, y: 0 }, { x: 1, y: 1 }, w)];
      case "chevron":
        return [band({ x: 0, y: 0.95 }, { x: 0.5, y: 0.35 }, w * 0.9), band({ x: 0.5, y: 0.35 }, { x: 1, y: 0.95 }, w * 0.9)];
      case "cross":
        return [rect(0.5 - w * 0.75, 0, 0.5 + w * 0.75, 1), rect(0, 0.42 - w * 0.75, 1, 0.42 + w * 0.75)];
      case "saltire":
        return [band({ x: 0, y: 0 }, { x: 1, y: 1 }, w * 0.8), band({ x: 1, y: 0 }, { x: 0, y: 1 }, w * 0.8)];
      case "quarterly":
        return [rect(0, 0, 0.5, 0.5), rect(0.5, 0.5, 1, 1)];
      case "per_pale":
        return [rect(0.5, 0, 1, 1)];
      case "per_fess":
        return [rect(0, 0.5, 1, 1)];
      case "chief":
        return [rect(0, 0, 1, 0.32)];
      case "bordure":
        return [rect(0, 0, 1, 0.12), rect(0, 0.88, 1, 1), rect(0, 0, 0.12, 1), rect(0.88, 0, 1, 1)];
    }
  })();
  return shapes.map(clipToSquare).filter((p) => p.length >= 3);
}

/** A tincture as a CSS colour, for the panels. */
export function css(tincture: Tincture): string {
  return `#${TINCTURES[tincture].toString(16).padStart(6, "0")}`;
}
