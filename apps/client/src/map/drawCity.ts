import { BALANCE, type GateSide, type Rect } from "@hradby/rules";
import type { BuildingView, CityView } from "@hradby/shared";
import { Container, Graphics, Matrix, Polygon, Sprite, Texture } from "pixi.js";
import { colors } from "../theme.ts";
import { NO_ART, forLevel, type GroundKind, type MapArt, type RoofVariant } from "./art.ts";
import { IDENTITY, blockLanes, frameLookup, framed, framedDiamond, laneDecor, laneStrip, type Frame } from "./blocks.ts";
import { cityEstates, drawDomains, drawEstateBanners, drawEstateGround } from "./drawEstates.ts";
import { contactShadow, decorSprite, softPatch, type Scenery } from "./drawScenery.ts";
import { hash, moatClearance, plotDecor, squareDecor, yardDecor, type Clearance, type Decor } from "./scenery.ts";
import {
  METRICS,
  area,
  box,
  depth,
  diamond,
  groundMapping,
  groundTexture,
  spriteBetween,
  roof,
  silhouette,
  toScreen,
  wallTexture,
  wallTileCell,
  type Affine,
  type Footprint,
  type Point,
} from "./iso.ts";
import {
  BRIDGE,
  BUILDING_SPRITE,
  BUILDING_YARD,
  FORTIFICATION_GROWTH,
  GROUND_TINT,
  MOAT,
  MOAT_CLEARANCE,
  MOAT_FROM,
  PALISADE_TILE,
  GATE_HEIGHT,
  GATE_SPRITE,
  GROUND_TEXTURE_CELLS,
  LANE,
  TOWER_GROWTH,
  TOWER_SPRITE,
  WALL_HEIGHT,
  WALL_TILE,
  buildingFoot,
  buildingWidth,
  shade,
  shapeAt,
} from "./style.ts";

/** What a siege adds to the map: the army before the gate and the fires inside. Display only. */
export interface SiegeOverlay {
  gate: GateSide;
  attackers: number;
  /** Plots hit by fire or plunder so far. */
  burned: ReadonlySet<string>;
  /** Plots whose fire was put out. */
  saved: ReadonlySet<string>;
  breached: boolean;
}

export interface DrawOptions {
  city: CityView;
  siege?: SiegeOverlay | null;
  houseId: string;
  selectedPlotId: string | null;
  onSelectPlot: (plotId: string) => void;
  /** True while the user drags the map, so the end of a drag does not select a plot. */
  isDragging: () => boolean;
  /** Generated art; whatever is missing is drawn as a placeholder shape. */
  art?: MapArt;
  /** The land around the city, drawn once by the map view and kept between redraws. */
  scenery?: Scenery | null;
  /** Colour the map by domains: who owns which plot (M8). */
  domains?: boolean;
}

function matrix(t: Affine): Matrix {
  return new Matrix(t.a, t.b, t.c, t.d, t.tx, t.ty);
}

function footprint(r: Rect): Footprint {
  return { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h };
}

function overlap(a: Footprint, b: Footprint): Footprint | null {
  const f = { x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) };
  return f.x0 < f.x1 && f.y0 < f.y1 ? f : null;
}

/** The ground as textured areas: meadow, the lawn inside the walls, roads, streets and the square. */
function drawGroundArt(g: Graphics, layout: CityView["layout"], art: MapArt) {
  const paint = (f: Footprint, kind: Exclude<GroundKind, "moat" | "bridge">, fallback: number) => {
    const texture = art.ground[kind];
    if (!texture) {
      g.poly(area(f)).fill(fallback);
      return;
    }
    g.poly(area(f)).fill({
      texture,
      matrix: matrix(groundTexture(texture.width, GROUND_TEXTURE_CELLS[kind])),
      textureSpace: "global",
      color: GROUND_TINT,
    });
  };
  const inner = footprint(layout.inner);
  paint({ x0: 0, y0: 0, x1: layout.size, y1: layout.size }, "grass", colors.rural);
  paint(inner, "lawn", colors.city);
  // The lanes between blocks (M9), paved with the street's cobbles, lighter.
  const cobbles = art.ground.street;
  for (const lane of blockLanes(layout.blocks)) {
    const strip = area(laneStrip(lane, LANE.width));
    if (!cobbles) g.poly(strip).fill(shade(colors.street, 1.04));
    else
      g.poly(strip).fill({
        texture: cobbles,
        matrix: matrix(groundTexture(cobbles.width, GROUND_TEXTURE_CELLS.street)),
        textureSpace: "global",
        color: LANE.tint,
      });
  }
  for (const street of layout.streets) {
    const f = footprint(street);
    paint(f, "road", colors.street);
    const inside = overlap(f, inner);
    if (inside) paint(inside, "street", colors.street);
  }
  paint(footprint(layout.square), "square", colors.square);
}

/** The fountain, market stalls and lanterns on the square, and the lanterns and trees along the lanes. */
function drawSquare(objects: Container, shadows: Container, layout: CityView["layout"], art: MapArt) {
  const onStreet = (x: number, y: number) => layout.streets.some((s) => inRect(x, y, s));
  const lanes = laneDecor(blockLanes(layout.blocks), LANE.width, onStreet);
  for (const decor of [...squareDecor(layout.square), ...lanes]) {
    const sprite = decorSprite(art, decor, shadows);
    if (sprite) objects.addChild(sprite);
  }
}

/**
 * A moat around the outside of the walls (see MOAT): a painted strip of water between stone and grass banks,
 * a little away from the foot of the walls, with a wooden bridge before each gate.
 */
function drawMoat(g: Graphics, layout: CityView["layout"], art: MapArt) {
  const moat = art.ground.moat;
  if (!moat) return;
  const near = layout.inner.x - 0.5;
  const far = layout.inner.x + layout.inner.w + 0.5;
  // The ring between the inner and outer edge, cut into four sides with mitred corners; each side lays the painted
  // moat strip along itself, its band of stones and water (MOAT.band of the image's height) across the moat.
  const c = layout.size / 2;
  const half = (far - near) / 2;
  const ri = half + MOAT.inner;
  const ro = half + MOAT.outer;
  const vTop = MOAT.band[0] * moat.height;
  const across = (ro - ri) / ((MOAT.band[1] - MOAT.band[0]) * moat.height);
  const along = MOAT.cells / moat.width;
  const sides = [
    // [corners of the side in grid units, origin of the strip, along, across]
    { at: [c - ri, c + ri, c + ri, c + ri, c + ro, c + ro, c - ro, c + ro], o: { x: 0, y: c + ri }, u: { x: 1, y: 0 }, v: { x: 0, y: 1 } },
    { at: [c - ri, c - ri, c + ri, c - ri, c + ro, c - ro, c - ro, c - ro], o: { x: 0, y: c - ri }, u: { x: 1, y: 0 }, v: { x: 0, y: -1 } },
    { at: [c + ri, c - ri, c + ri, c + ri, c + ro, c + ro, c + ro, c - ro], o: { x: c + ri, y: 0 }, u: { x: 0, y: 1 }, v: { x: 1, y: 0 } },
    { at: [c - ri, c - ri, c - ri, c + ri, c - ro, c + ro, c - ro, c - ro], o: { x: c - ri, y: 0 }, u: { x: 0, y: 1 }, v: { x: -1, y: 0 } },
  ];
  for (const side of sides) {
    const points: number[] = [];
    for (let i = 0; i < 8; i += 2) {
      const p = toScreen(side.at[i] ?? 0, side.at[i + 1] ?? 0);
      points.push(p.x, p.y);
    }
    const t = groundMapping(
      { x: side.o.x - side.v.x * vTop * across, y: side.o.y - side.v.y * vTop * across },
      { x: side.u.x * along, y: side.u.y * along },
      { x: side.v.x * across, y: side.v.y * across },
    );
    // Tinted less than the land: the water stays clear and bright.
    g.poly(points).fill({ texture: moat, matrix: matrix(t), textureSpace: "global", color: MOAT.tint });
  }

  const bridge = art.ground.bridge;
  if (bridge) for (const gate of layout.gates) drawBridge(g, gate, bridge);
}

/**
 * The bridge before a gate: a painted deck seen from above, laid flat across the moat like the moat itself, so it
 * runs exactly along the road and lies under everything that stands. Its planks run across the road.
 */
function drawBridge(g: Graphics, gate: CityView["layout"]["gates"][number], texture: Texture) {
  const { half, from, beyond } = BRIDGE;
  const alongX = gate.rect.w > gate.rect.h;
  const out = gate.side === "north" || gate.side === "west" ? -1 : 1;
  const gx = gate.rect.x + gate.rect.w / 2;
  const gy = gate.rect.y + gate.rect.h / 2;
  const to = MOAT.outer + beyond;
  const [lo, hi] = alongX
    ? [Math.min(gy + out * from, gy + out * to), Math.max(gy + out * from, gy + out * to)]
    : [Math.min(gx + out * from, gx + out * to), Math.max(gx + out * from, gx + out * to)];
  const deck: Footprint = alongX
    ? { x0: gx - half, x1: gx + half, y0: lo, y1: hi }
    : { x0: lo, x1: hi, y0: gy - half, y1: gy + half };
  // Its shadow on the water, pushed away from the light.
  const d = 0.06;
  g.poly(area({ x0: deck.x0 + d, y0: deck.y0 + d, x1: deck.x1 + d, y1: deck.y1 + d })).fill({
    color: 0x0d2a24,
    alpha: 0.3,
  });
  // The image's width spans the bridge across, its height the length of the bridge.
  const across = (2 * half) / texture.width;
  const length = (to - from) / texture.height;
  const t = alongX
    ? groundMapping({ x: deck.x0, y: lo }, { x: across, y: 0 }, { x: 0, y: length })
    : groundMapping({ x: lo, y: deck.y0 }, { x: 0, y: across }, { x: length, y: 0 });
  g.poly(area(deck)).fill({ texture, matrix: matrix(t), textureSpace: "global", color: MOAT.tint });
}

/** The ground as a checker of flat cells, for when there is no ground art. */
function drawGroundPlaceholder(g: Graphics, layout: CityView["layout"]) {
  for (let y = 0; y < layout.size; y++) {
    for (let x = 0; x < layout.size; x++) {
      const inside = inRect(x, y, layout.inner);
      const street = layout.streets.some((s) => inRect(x, y, s));
      let color: number = inside ? colors.city : colors.rural;
      if (street) color = colors.street;
      if (inRect(x, y, layout.square)) color = colors.square;
      if ((x + y) % 2 === 1) color = shade(color, 0.97);
      g.poly(diamond(x, y)).fill(color);
    }
  }
}

/** A straight run of wall cells between towers and gates: along the x axis on row `line`, or along y on column `line`. */
interface WallRun {
  alongX: boolean;
  line: number;
  from: number;
  to: number;
  /** Drawn from `start` to `end` along the wall: past `from` and `to` into the towers and gates at its ends. */
  start: number;
  end: number;
  /**
   * Set when the run comes out of a gate at its start: the gate's z. The gatehouse's right tower shows its side
   * there and the wall stands in front of it, so the run's first piece is drawn over the gate, from that side on.
   */
  overGate: number | null;
}

/**
 * Where a gatehouse stands, worked out from the layout alone: its towers span GATE_SPRITE.span cells along the
 * wall, centred on the road, their fronts GATE_SPRITE.front beyond the wall's middle line. `left` and `right` are
 * the grid points the image's feet go on (see GateFeet), `start` and `end` its extent along the wall.
 */
export function gatePlacement(gate: CityView["layout"]["gates"][number]) {
  const { x, y, w, h } = gate.rect;
  const alongX = w > h;
  const center = alongX ? x + w / 2 : y + h / 2;
  const across = (alongX ? y : x) + 0.5 + GATE_SPRITE.front;
  const start = center - GATE_SPRITE.span / 2;
  const end = center + GATE_SPRITE.span / 2;
  const at = (along: number): Point => (alongX ? { x: along, y: across } : { x: across, y: along });
  // Over the wall cells beside it, which its towers overlap.
  const z = depth(x + w - 1, y + h - 1) + 1.35;
  return { alongX, start, end, left: at(start), right: at(end), z };
}

/**
 * Lines a run of wall with the seamless wall tile, repeating along it (mirrored along the y axis). One piece per
 * cell, so each sorts by depth with the plots around its own cell; all pieces of a run share one texture mapping,
 * so they meet without a seam. Both ends reach a little under the tower or gate next to them.
 */
function drawWallRun(objects: Container, texture: Texture, run: WallRun, level: number) {
  const { height, growth, stretch, pad, front } = WALL_TILE;
  const at = (along: number) =>
    run.alongX ? toScreen(along, run.line + 0.5 + front) : toScreen(run.line + 0.5 + front, along);
  // Level 1 is the palisade (M8), with its own, lower tile.
  const palisade = level <= 1;
  const t = wallTexture(
    run.alongX,
    at(run.from),
    texture.height,
    texture.height - pad,
    palisade ? PALISADE_TILE.height : height * (1 + growth * (level - 1)),
    palisade ? PALISADE_TILE.stretch : stretch,
  );
  const fill = { texture, matrix: matrix(t), textureSpace: "global" as const };
  const perCell = wallTileCell(t);
  const corner = (u: number, v: number) => [t.a * u + t.tx, t.b * u + t.d * v + t.ty];
  // Half a screen pixel of overlap, so no hairline shows between neighbouring pieces.
  const seam = 0.5 / Math.abs(t.a);
  const piece = (start: number, end: number, cell: number, z?: number) => {
    const u0 = (start - run.from) * perCell;
    const u1 = (end - run.from) * perCell + seam;
    const g = new Graphics();
    g.poly([...corner(u0, 0), ...corner(u1, 0), ...corner(u1, texture.height), ...corner(u0, texture.height)]).fill(
      fill,
    );
    g.zIndex = z ?? (run.alongX ? depth(cell, run.line) : depth(run.line, cell)) + 0.3;
    g.eventMode = "none";
    objects.addChild(g);
  };
  // One piece per cell, clipped to the run's drawn extent. The ends sort with the tower or gate cell they reach
  // into, so its sprite covers them, except the start of a run coming out of a gate (see WallRun.overGate).
  for (let cell = Math.floor(run.start); cell < run.end; cell++) {
    const first = cell === Math.floor(run.start);
    const z = first && run.overGate !== null ? run.overGate + 0.01 : undefined;
    piece(Math.max(cell, run.start), Math.min(cell + 1, run.end), cell, z);
  }
}

/**
 * The runs of wall between the corners and the gates. With `gateArt`, the runs end at the gatehouses' towers
 * (see gatePlacement): into the left tower, which hides the wall behind it, and out of the right tower's side;
 * without it, a little into the placeholder gate blocks.
 */
function wallRuns(layout: CityView["layout"], gateArt: boolean): WallRun[] {
  const near = layout.inner.x - 1;
  const far = layout.inner.x + layout.inner.w;
  const gateCells = new Set(
    layout.gates.flatMap((g) => {
      const cells: string[] = [];
      for (let x = g.rect.x; x < g.rect.x + g.rect.w; x++) {
        for (let y = g.rect.y; y < g.rect.y + g.rect.h; y++) cells.push(`${x},${y}`);
      }
      return cells;
    }),
  );
  const { overhang, intoGate } = WALL_TILE;
  const gateAt = (alongX: boolean, line: number, k: number) =>
    layout.gates.find((g) => inRect(alongX ? k : line, alongX ? line : k, g.rect));
  const runs: WallRun[] = [];
  for (const [alongX, line] of [
    [true, near],
    [true, far],
    [false, near],
    [false, far],
  ] as const) {
    let from: number | null = null;
    for (let k = near + 1; k <= far; k++) {
      const open = k < far && !gateCells.has(alongX ? `${k},${line}` : `${line},${k}`);
      if (open && from === null) from = k;
      if (!open && from !== null) {
        const to = k - 1;
        const before = gateArt ? gateAt(alongX, line, from - 1) : undefined;
        const after = gateArt ? gateAt(alongX, line, to + 1) : undefined;
        const out = before ? gatePlacement(before) : null;
        runs.push({
          alongX,
          line,
          from,
          to,
          start: out ? out.end : from - overhang,
          end: after ? gatePlacement(after).start + intoGate : to + 1 + overhang,
          overGate: out ? out.z : null,
        });
        from = null;
      }
    }
  }
  return runs;
}

/** A sprite standing on the ground point (gx, gy), `width` cells wide, mirrored for walls along the y axis. */
function standing(texture: Texture, gx: number, gy: number, width: number, groundY: number, mirrored = false): Sprite {
  const sprite = new Sprite(texture);
  const scale = (width * METRICS.tileW) / texture.width;
  sprite.anchor.set(0.5, groundY);
  sprite.scale.set(mirrored ? -scale : scale, scale);
  const at = toScreen(gx, gy);
  sprite.position.set(at.x, at.y);
  sprite.eventMode = "none";
  return sprite;
}

function roofColor(building: BuildingView, houseId: string, houseIndex: Map<string, number>): number {
  // NPC houses' buildings wear the grey roofs of other houses.
  if (building.npcHouseId) return colors.otherRoofs[1];
  if (building.ownerHouseId === null) return colors.shared;
  if (building.ownerHouseId === houseId) return colors.own;
  return colors.otherRoofs[(houseIndex.get(building.ownerHouseId) ?? 0) % colors.otherRoofs.length] ?? colors.otherRoofs[0];
}

/** Which roof a building's sprite has: own red, shared blue, other houses brown or grey (as in roofColor). */
function roofVariant(building: BuildingView, houseId: string, houseIndex: Map<string, number>): RoofVariant {
  if (building.npcHouseId) return "grey";
  if (building.ownerHouseId === null) return "shared";
  if (building.ownerHouseId === houseId) return "own";
  return (houseIndex.get(building.ownerHouseId) ?? 0) % 2 === 0 ? "brown" : "grey";
}

/** How wide (in cells) a building's sprite stands on its plot: it grows with the level, see buildingWidth. */
export function buildingCells(building: BuildingView): number {
  const shared = building.ownerHouseId === null && !building.npcHouseId;
  return buildingWidth(Math.max(1, building.level), BALANCE.levels.max, shared);
}

/**
 * A building's sprite standing on its plot, or null while there is none. It grows with each level, from a
 * cottage in the middle of its yard to the whole plot (buildingWidth); the image's bottom (the front of the
 * building) stands on the front corner of that footprint. A new building under construction is a building site;
 * one being upgraded shows its current level with scaffolding in front.
 */
function buildingSprite(
  art: MapArt,
  building: BuildingView,
  roof: RoofVariant,
  x: number,
  y: number,
  clear: Clearance,
  frame: Frame = IDENTITY,
): Container | null {
  const constructing = building.status === "constructing";
  const site = art.decor.construction;
  // Mirrored on some plots, so a street of the same building does not read as copies.
  const flip = hash(x, y, 201) < 0.5 ? -1 : 1;
  const place = (texture: Texture, cells: number, gx: number, gy: number) => {
    const sprite = new Sprite(texture);
    const scale = (cells * clear.scale * frame.s * METRICS.tileW) / texture.width;
    sprite.scale.set(scale * flip, scale);
    sprite.anchor.set(0.5, 1);
    const p = framed(frame, x + gx + clear.dx, y + gy + clear.dy);
    const at = toScreen(p.x, p.y);
    sprite.position.set(at.x, at.y);
    return sprite;
  };
  const holder = new Container();
  holder.eventMode = "none";
  if (constructing && building.level === 0) {
    if (!site) return null;
    const foot = buildingFoot(BUILDING_SPRITE.site);
    holder.addChild(place(site, BUILDING_SPRITE.site, foot, foot));
    return holder;
  }
  const texture = art.buildings.get(building.type, Math.max(1, building.level), roof);
  if (!texture) return null;
  const cells = buildingCells(building);
  const foot = buildingFoot(cells);
  holder.addChild(place(texture, cells, foot, foot));
  if (constructing && site) {
    // Scaffolding at the front right corner of the plot.
    holder.addChild(place(site, BUILDING_SPRITE.site * 0.5, 0.95, 0.65));
  }
  return holder;
}

/** A decor on a plot moved off the moat (clear) and into its block's frame. */
function moveDecor(decor: Decor, clear: Clearance, frame: Frame): Decor {
  const p = framed(frame, decor.x + clear.dx, decor.y + clear.dy);
  return { ...decor, x: p.x, y: p.y, scale: decor.scale * clear.scale * frame.s };
}

function inRect(x: number, y: number, r: { x: number; y: number; w: number; h: number }) {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

function drawBox(g: Graphics, x: number, y: number, inset: number, height: number, color: number, alpha = 1, base = 0) {
  const faces = box(x, y, inset, height, undefined, base);
  g.poly(faces.left).fill({ color: shade(color, 0.86), alpha });
  g.poly(faces.right).fill({ color: shade(color, 0.72), alpha });
  g.poly(faces.top).fill({ color, alpha });
}

/** Draws one building standing on cell (x, y). Returns its total height for the click area. */
function drawBuilding(g: Graphics, x: number, y: number, building: BuildingView, roofTint: number, ridge: number): number {
  const level = Math.max(1, building.level + (building.status === "constructing" ? 1 : 0));
  const s = shapeAt(building.type, level);
  const constructing = building.status === "constructing";
  const alpha = constructing ? 0.45 : 1;

  if (s.kind === "field") {
    g.poly(diamond(x, y, s.inset)).fill({ color: s.walls, alpha });
    // Furrows along the x axis, more of them with every level.
    const rows = 3 + level;
    for (let i = 1; i < rows; i++) {
      const t = s.inset + ((1 - 2 * s.inset) * i) / rows;
      const a = toScreen(x + s.inset, y + t);
      const b = toScreen(x + 1 - s.inset, y + t);
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 1.5, color: shade(s.walls, 0.75), alpha });
    }
    g.poly(diamond(x, y, s.inset)).stroke({ width: 2, color: roofTint, alpha: 0.9 });
    return 0.1;
  }

  if (s.kind === "pile") {
    // A stepped heap of stone, one step per level.
    const steps = Math.min(level, 4);
    for (let i = 0; i < steps; i++) {
      drawBox(g, x, y, s.inset + i * 0.08, (s.height / steps) * (i + 1), shade(s.walls, 1 - i * 0.04), alpha);
    }
    g.poly(diamond(x, y, s.inset)).stroke({ width: 2, color: roofTint, alpha: 0.9 });
    return s.height;
  }

  drawBox(g, x, y, s.inset, s.height, s.walls, alpha);
  let top = s.height;

  if (s.kind === "house") {
    const r = roof(x, y, s.inset - 0.04, s.height, s.roof);
    g.poly(r.right).fill({ color: shade(roofTint, 0.78), alpha });
    g.poly(r.left).fill({ color: roofTint, alpha });
    g.poly(r.gable).fill({ color: shade(s.walls, 0.8), alpha });
    g.moveTo(r.ridge[0].x, r.ridge[0].y)
      .lineTo(r.ridge[1].x, r.ridge[1].y)
      .stroke({ width: 2, color: ridge, alpha });
    top += s.roof;
  } else {
    // Flat roofs carry the owner's color as a band on top.
    g.poly(diamond(x, y, s.inset + 0.06, s.height)).fill({ color: roofTint, alpha: alpha * 0.85 });
  }

  if (s.feature === "chimney") {
    // On the front slope, from the eaves up past the ridge.
    drawBox(g, x + 0.15, y + 0.3, 0.38, top + 0.2, 0x6e6a61, alpha, s.height);
    top += 0.2;
  } else if (s.feature === "wheel") {
    const c = toScreen(x + 1 - s.inset, y + 0.5, undefined, s.height * 0.45);
    g.circle(c.x, c.y, 9).stroke({ width: 3, color: 0x6b4f33, alpha });
  } else if (s.feature === "logs") {
    for (let i = 0; i < 3; i++) {
      const a = toScreen(x + 0.12, y + 0.82 - i * 0.05, undefined, 0.05 + i * 0.06);
      const b = toScreen(x + 0.62, y + 0.82 - i * 0.05, undefined, 0.05 + i * 0.06);
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 4, color: 0x8a6239, alpha });
    }
  } else if (s.feature === "tower") {
    // A bell tower at the front corner, taller with each level.
    const towerTop = top + 0.5 + 0.12 * (level - 1);
    drawBox(g, x + 0.5, y + 0.5, 0.12, towerTop, shade(s.walls, 0.95), alpha, s.height);
    const r = roof(x + 0.5, y + 0.5, 0.1, towerTop, 0.3);
    g.poly(r.right).fill({ color: shade(roofTint, 0.78), alpha });
    g.poly(r.left).fill({ color: roofTint, alpha });
    g.moveTo(r.ridge[0].x, r.ridge[0].y).lineTo(r.ridge[1].x, r.ridge[1].y).stroke({ width: 2, color: ridge, alpha });
    top = towerTop + 0.3;
  } else if (s.feature === "awning") {
    // Market stalls: striped awnings in a row.
    for (let i = 0; i < 3; i++) {
      const stall = box(x + 0.08 + i * 0.28, y + 0.25, 0.04, s.height + 0.25, undefined, s.height + 0.15);
      g.poly(stall.top).fill({ color: i % 2 ? 0xf4ecd8 : roofTint, alpha });
      g.poly(stall.left).fill({ color: shade(i % 2 ? 0xf4ecd8 : roofTint, 0.85), alpha });
    }
    top += 0.25;
  } else if (s.feature === "entrance") {
    const a = toScreen(x + 1 - s.inset, y + 0.38, undefined, 0);
    const b = toScreen(x + 1 - s.inset, y + 0.62, undefined, s.height * 0.8);
    g.rect(Math.min(a.x, b.x) - 4, b.y, 8, a.y - b.y).fill({ color: 0x2b2520, alpha });
  }

  if (constructing) {
    // Scaffolding: the outline of the finished building.
    const faces = box(x, y, s.inset, s.height);
    for (const face of [faces.left, faces.right, faces.top]) {
      g.poly(face).stroke({ width: 1.5, color: 0x6b4f33, alpha: 0.9 });
    }
  }
  return top;
}

/** Most soldiers drawn before the gate; one figure stands for several men. */
const MAX_FIGURES = 24;
const MEN_PER_FIGURE = 3;

/** The cells of the road outside a gate, nearest to the gate first. */
function roadOutside(gate: CityView["layout"]["gates"][number], depthCells: number): { x: number; y: number }[] {
  const cells: { x: number; y: number }[] = [];
  const { x, y, w, h } = gate.rect;
  for (let k = 1; k <= depthCells; k++) {
    for (let i = 0; i < Math.max(w, h); i++) {
      if (gate.side === "north") cells.push({ x: x + i, y: y - k });
      if (gate.side === "south") cells.push({ x: x + i, y: y + k });
      if (gate.side === "west") cells.push({ x: x - k, y: y + i });
      if (gate.side === "east") cells.push({ x: x + k, y: y + i });
    }
  }
  return cells;
}

function drawSiege(objects: Container, city: CityView, siege: SiegeOverlay, frameOf: (x: number, y: number) => Frame) {
  const gate = city.layout.gates.find((g) => g.side === siege.gate);
  if (!gate) return;
  const figures = Math.min(MAX_FIGURES, Math.ceil(siege.attackers / MEN_PER_FIGURE));
  const spots = roadOutside(gate, city.layout.inner.x - 1).flatMap((cell) =>
    [0.25, 0.75].flatMap((dy) => [0.25, 0.75].map((dx) => ({ x: cell.x + dx, y: cell.y + dy }))),
  );
  for (const spot of spots.slice(0, figures)) {
    const g = new Graphics();
    g.eventMode = "none";
    g.zIndex = depth(spot.x, spot.y) + 0.6;
    // A box of 0.2 x 0.2 centered on the spot, with a lighter head.
    drawBox(g, spot.x - 0.5, spot.y - 0.5, 0.4, 0.4, colors.danger);
    drawBox(g, spot.x - 0.5, spot.y - 0.5, 0.44, 0.52, 0xe3c9a8, 1, 0.4);
    objects.addChild(g);
  }
  if (siege.breached) {
    for (let gx = gate.rect.x; gx < gate.rect.x + gate.rect.w; gx++) {
      for (let gy = gate.rect.y; gy < gate.rect.y + gate.rect.h; gy++) {
        const g = new Graphics();
        g.eventMode = "none";
        g.zIndex = depth(gx, gy) + 0.7;
        drawBox(g, gx, gy, 0.02, 0.25, shade(colors.gate, 0.7));
        objects.addChild(g);
      }
    }
  }

  const plotById = new Map(city.plots.map((p) => [p.id, p]));
  for (const plotId of siege.burned) {
    const plot = plotById.get(plotId);
    if (!plot) continue;
    const g = new Graphics();
    g.eventMode = "none";
    g.zIndex = depth(plot.x, plot.y) + 0.8;
    const frame = frameOf(plot.x, plot.y);
    g.poly(framedDiamond(frame, plot.x, plot.y, 0.08)).fill({ color: 0xd9531e, alpha: 0.45 });
    // Three tongues of flame.
    for (const [dx, dy, height] of [
      [0.35, 0.45, 0.9],
      [0.6, 0.4, 1.2],
      [0.5, 0.7, 0.8],
    ] as const) {
      const p = framed(frame, plot.x + dx, plot.y + dy);
      const base = toScreen(p.x, p.y);
      const tip = toScreen(p.x, p.y, undefined, height);
      g.poly([base.x - 7, base.y, tip.x, tip.y, base.x + 7, base.y]).fill({ color: 0xf08a24, alpha: 0.85 });
      g.poly([base.x - 3, base.y, tip.x, tip.y + 10, base.x + 3, base.y]).fill({ color: 0xffd166, alpha: 0.9 });
    }
    objects.addChild(g);
  }
  for (const plotId of siege.saved) {
    const plot = plotById.get(plotId);
    if (!plot) continue;
    const g = new Graphics();
    g.eventMode = "none";
    g.zIndex = depth(plot.x, plot.y) + 0.8;
    g.poly(framedDiamond(frameOf(plot.x, plot.y), plot.x, plot.y, 0.1)).stroke({ width: 3, color: colors.shared, alpha: 0.9 });
    objects.addChild(g);
  }
}

/** Builds the whole isometric scene. Objects further back are drawn first (sorted by depth). */
export function drawCity({
  city,
  siege,
  houseId,
  selectedPlotId,
  onSelectPlot,
  isDragging,
  art = NO_ART,
  scenery = null,
  domains = false,
}: DrawOptions): Container {
  const { layout } = city;
  // Plots in blocks (M9) are drawn in their block's frame, leaving room for the lanes.
  const frameOf = frameLookup(layout, LANE.width);
  const scene = new Container();
  const ground = new Graphics();
  // Soft shadows of everything standing on the map, on the ground under all of it.
  const shadows = new Container();
  const yards = new Container();
  const hover = new Graphics();
  const objects = new Container();
  objects.sortableChildren = true;
  if (scenery) scene.addChild(scenery.ground);
  scene.addChild(ground);
  if (scenery) scene.addChild(scenery.patches);
  scene.addChild(yards, shadows, hover);
  if (scenery) scene.addChild(scenery.back);
  scene.addChild(objects);
  if (scenery) scene.addChild(scenery.front);
  // Over everything, like a political map: the city coloured by domains, with the houses' names.
  const domainLayer = new Graphics();
  domainLayer.eventMode = "none";
  const labels = new Container();
  scene.addChild(domainLayer, labels);

  const fort = city.fortifications;
  // A camp of exiles (M8) has no walls, gates or moat yet.
  const walled = fort.walls >= 1;
  const wallHeight = WALL_HEIGHT * (1 + FORTIFICATION_GROWTH * (fort.walls - 1));
  const wallArt = forLevel(art.walls, fort.walls);
  const gateSideOf = new Map(
    layout.gates.flatMap((gate) => {
      const cells: [string, typeof gate.side][] = [];
      for (let gx = gate.rect.x; gx < gate.rect.x + gate.rect.w; gx++) {
        for (let gy = gate.rect.y; gy < gate.rect.y + gate.rect.h; gy++) cells.push([`${gx},${gy}`, gate.side]);
      }
      return cells;
    }),
  );
  const wallNear = layout.inner.x - 1;
  const wallFar = layout.inner.x + layout.inner.w;

  const textured = Object.keys(art.ground).length > 0;
  if (textured) {
    drawGroundArt(ground, layout, art);
    if (fort.walls >= MOAT_FROM) drawMoat(ground, layout, art);
    drawSquare(objects, shadows, layout, art);
  } else drawGroundPlaceholder(ground, layout);

  // Plot outlines. On the art only the house's own plots, softly in its color: the land reads as land, not as a
  // grid, and any other plot shows its outline when pointed at.
  for (const plot of city.plots) {
    const mine = plot.ownerHouseId === houseId;
    if (textured && !mine) continue;
    ground.poly(framedDiamond(frameOf(plot.x, plot.y), plot.x, plot.y, 0.04)).stroke({
      width: mine ? 1.5 : 1,
      color: mine ? colors.own : colors.border,
      alpha: mine ? (textured ? 0.4 : 0.8) : 0.6,
    });
  }
  const selected = city.plots.find((p) => p.id === selectedPlotId);
  if (selected) {
    const outline = framedDiamond(frameOf(selected.x, selected.y), selected.x, selected.y, 0.04);
    ground.poly(outline).fill({ color: colors.text, alpha: 0.12 });
    ground.poly(outline).stroke({ width: 3, color: colors.text });
  }

  // Gates and corner towers as sprites, where the art exists.
  const gateSprites = new Set<GateSide>();
  for (const gate of walled ? layout.gates : []) {
    const gateArt = forLevel(art.gates, fort.gates[gate.side]);
    if (!gateArt) continue;
    // The image's measured tower feet go exactly on their grid points: size, position and the mirroring for
    // walls along the y axis all follow from that.
    const place = gatePlacement(gate);
    const left = toScreen(place.left.x, place.left.y);
    const right = toScreen(place.right.x, place.right.y);
    const sprite = new Sprite(gateArt.texture);
    sprite.setFromMatrix(matrix(spriteBetween(gateArt.feet.left, gateArt.feet.right, left, right)));
    sprite.zIndex = place.z;
    sprite.eventMode = "none";
    objects.addChild(sprite);
    shadows.addChild(contactShadow((left.x + right.x) / 2, (left.y + right.y) / 2, Math.abs(right.x - left.x)));
    gateSprites.add(gate.side);
  }
  const tower = forLevel(art.towers, fort.walls);
  const corner = (x: number, y: number) => (x === wallNear || x === wallFar) && (y === wallNear || y === wallFar);
  if (tower && walled) {
    const width = TOWER_SPRITE.width * (1 + TOWER_GROWTH * (fort.walls - 1));
    for (const [x, y] of [
      [wallNear, wallNear],
      [wallFar, wallNear],
      [wallFar, wallFar],
      [wallNear, wallFar],
    ] as const) {
      const sprite = standing(tower, x + 0.5, y + 0.5, width, TOWER_SPRITE.groundY);
      sprite.zIndex = depth(x, y) + 0.55;
      objects.addChild(sprite);
      const foot = toScreen(x + 0.5, y + 0.5);
      shadows.addChild(contactShadow(foot.x, foot.y, width * METRICS.tileW));
    }
  }

  if (wallArt && walled) for (const run of wallRuns(layout, gateSprites.size > 0)) drawWallRun(objects, wallArt, run, fort.walls);

  // Placeholders for whatever has no art: a ring of stone blocks with gate blocks.
  for (let y = wallNear; y <= (walled ? wallFar : wallNear - 1); y++) {
    for (let x = wallNear; x <= wallFar; x++) {
      const onRing = x === wallNear || x === wallFar || y === wallNear || y === wallFar;
      if (!onRing) continue;
      const side = gateSideOf.get(`${x},${y}`);
      if (side ? gateSprites.has(side) : corner(x, y) ? tower : wallArt) continue;
      const g = new Graphics();
      g.eventMode = "none";
      g.zIndex = depth(x, y);
      if (side) {
        const gateHeight = GATE_HEIGHT * (1 + FORTIFICATION_GROWTH * (fort.gates[side] - 1));
        drawBox(g, x, y, 0.02, gateHeight, colors.gate);
        // The gate opening on both visible faces.
        const front = box(x, y, 0.3, GATE_HEIGHT * 0.65);
        g.poly(front.left).fill(0x1d1a16);
        g.poly(front.right).fill(0x1d1a16);
      } else {
        drawBox(g, x, y, 0.08, wallHeight, colors.wall);
        // Crenellations.
        drawBox(g, x, y, 0.32, wallHeight + 0.15, shade(colors.wall, 1.08), 1, wallHeight);
      }
      objects.addChild(g);
    }
  }

  // Estates (M8): neighbouring plots of one owner share a yard and a banner with the owner's arms.
  const estates = cityEstates(city);
  const inEstate = new Set(estates.flatMap((e) => e.cells.map((c) => c.plotId)));
  const estateGround = new Graphics();
  drawEstateGround(estateGround, estates, frameOf);
  yards.addChild(estateGround);
  drawEstateBanners(objects, estates, houseId, frameOf);
  if (domains) drawDomains(domainLayer, labels, city, houseId, frameOf);

  // Plots with their buildings; each one is clickable over its whole silhouette.
  const houseIndex = new Map(city.houses.map((h, i) => [h.id, i]));
  const buildingOnPlot = new Map(city.buildings.map((b) => [b.plotId, b]));
  for (const plot of city.plots) {
    const holder = new Container();
    holder.zIndex = depth(plot.x, plot.y) + 0.5;
    const building = buildingOnPlot.get(plot.id);
    const clear =
      textured && fort.walls >= MOAT_FROM
        ? moatClearance(plot.x, plot.y, layout.inner, MOAT_CLEARANCE.push, MOAT_CLEARANCE.scale)
        : { dx: 0, dy: 0, scale: 1 };
    const frame = frameOf(plot.x, plot.y);
    const mid = framed(frame, plot.x + 0.5 + clear.dx, plot.y + 0.5 + clear.dy);
    const middle = toScreen(mid.x, mid.y);
    let height = 0;
    if (building) {
      const roof = roofVariant(building, houseId, houseIndex);
      const sprite = buildingSprite(art, building, roof, plot.x, plot.y, clear, frame);
      if (sprite && building.type !== "field") {
        // A yard of trodden earth, so the building stands on its own ground rather than on the meadow (an estate
        // has one yard for all its plots); a small building has a bush or flowers in its yard.
        const w = BUILDING_YARD.size * METRICS.tileW * 1.25 * clear.scale * frame.s;
        if (!inEstate.has(plot.id)) yards.addChild(softPatch(middle.x, middle.y, w, w / 2, BUILDING_YARD.color, BUILDING_YARD.alpha));
        if (building.level <= BUILDING_YARD.gardenUpTo) {
          for (const decor of yardDecor(plot.x, plot.y, buildingCells(building), BUILDING_SPRITE.back)) {
            const moved = moveDecor(decor, clear, frame);
            const garden = decorSprite(art, moved, shadows);
            if (garden) objects.addChild(garden);
          }
        }
      }
      if (sprite) {
        holder.addChild(sprite);
        height = Math.max(0, (sprite.height - METRICS.tileH) / METRICS.unitH);
        shadows.addChild(contactShadow(middle.x, middle.y, sprite.width));
      } else {
        const g = new Graphics();
        const shared = building.ownerHouseId === null && !building.npcHouseId;
        const tint = roofColor(building, houseId, houseIndex);
        height = drawBuilding(g, plot.x, plot.y, building, tint, shared ? colors.ridgeGold : shade(tint, 0.6));
        holder.addChild(g);
      }
    } else if (textured) {
      for (const decor of plotDecor(plot.x, plot.y, plot.kind === "rural")) {
        const moved = moveDecor(decor, clear, frame);
        const sprite = decorSprite(art, moved, shadows);
        if (sprite) objects.addChild(sprite);
      }
    }
    holder.eventMode = "static";
    holder.cursor = "pointer";
    holder.hitArea = new Polygon(silhouette(plot.x, plot.y, height));
    holder.on("pointertap", () => {
      if (!isDragging()) onSelectPlot(plot.id);
    });
    holder.on("pointerover", () => {
      hover.clear();
      const outline = framedDiamond(frame, plot.x, plot.y, 0.04);
      hover.poly(outline).fill({ color: 0xffffff, alpha: 0.18 });
      hover.poly(outline).stroke({ width: 2, color: 0xffffff, alpha: 0.85 });
    });
    holder.on("pointerout", () => hover.clear());
    objects.addChild(holder);
  }

  if (siege) drawSiege(objects, city, siege, frameOf);
  return scene;
}
