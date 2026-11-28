import type { GateSide, Rect } from "@hradby/rules";
import type { BuildingView, CityView } from "@hradby/shared";
import { Container, Graphics, Matrix, Polygon, Rectangle, Sprite, Texture } from "pixi.js";
import { colors } from "../theme.ts";
import { NO_ART, forLevel, type GroundKind, type MapArt } from "./art.ts";
import {
  METRICS,
  area,
  box,
  depth,
  diamond,
  groundTexture,
  roof,
  silhouette,
  toScreen,
  wallStrips,
  type Affine,
  type Footprint,
} from "./iso.ts";
import {
  FORTIFICATION_GROWTH,
  GATE_HEIGHT,
  GATE_SPRITE,
  GROUND_TEXTURE_CELLS,
  TOWER_GROWTH,
  TOWER_SPRITE,
  WALL_HEIGHT,
  WALL_SPRITE,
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
  const paint = (f: Footprint, kind: GroundKind, fallback: number) => {
    const texture = art.ground[kind];
    if (!texture) {
      g.poly(area(f)).fill(fallback);
      return;
    }
    g.poly(area(f)).fill({
      texture,
      matrix: matrix(groundTexture(texture.width, GROUND_TEXTURE_CELLS[kind])),
      textureSpace: "global",
    });
  };
  const inner = footprint(layout.inner);
  paint({ x0: 0, y0: 0, x1: layout.size, y1: layout.size }, "grass", colors.rural);
  paint(inner, "lawn", colors.city);
  for (const street of layout.streets) {
    const f = footprint(street);
    paint(f, "road", colors.street);
    const inside = overlap(f, inner);
    if (inside) paint(inside, "street", colors.street);
  }
  paint(footprint(layout.square), "square", colors.square);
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
}

/** Strips of a wall section texture, one per cell, cut once and reused by every redraw. */
const stripCache = new WeakMap<Texture, Texture[]>();

function wallStripTextures(texture: Texture): Texture[] {
  const cached = stripCache.get(texture);
  if (cached) return cached;
  const { frame } = texture;
  const strips = wallStrips(frame.width, WALL_SPRITE.cells, WALL_SPRITE.endTrim).map(
    // One pixel of overlap, so no hairline shows between neighbouring strips.
    (s) => new Texture({ source: texture.source, frame: new Rectangle(frame.x + s.x, frame.y, s.width + 1, frame.height) }),
  );
  stripCache.set(texture, strips);
  return strips;
}

/**
 * Lines a run of wall with painted sections, each WALL_SPRITE.cells long. Every section is cut into one strip
 * per cell, so each strip sorts by depth with the plots around its own cell. Sections along the y axis are mirrored.
 */
function drawWallRun(objects: Container, texture: Texture, run: WallRun) {
  const { cells, endTrim, stretch, footY } = WALL_SPRITE;
  const strips = wallStripTextures(texture);
  const step = METRICS.tileW / 2;
  const { width: w, height: h } = texture.frame;
  const scale = (cells * step) / (w * (1 - 2 * endTrim));
  // Image pixels (u, v) go to the screen through x = a·u, y = b·u + d·v. The wall in the image drops half a
  // pixel per pixel; `d` stretches it taller, and the shear `b` takes back what the stretch adds to its slope.
  const a = run.alongX ? scale : -scale;
  const d = scale * stretch;
  const b = (scale - d) / 2;
  // The foot of the wall in the middle of the image, which stands on the middle of the section's cells.
  const footU = w / 2;
  const footV = h - footY * w;
  for (let from = run.from; from <= run.to; from += cells) {
    const center = run.alongX
      ? toScreen(from + cells / 2, run.line + 0.5)
      : toScreen(run.line + 0.5, from + cells / 2);
    for (let i = 0; i < cells && from + i <= run.to; i++) {
      const strip = new Sprite(strips[i]);
      const u0 = (strips[i]?.frame.x ?? 0) - texture.frame.x;
      strip.setFromMatrix(
        new Matrix(a, b, 0, d, center.x + a * (u0 - footU), center.y + b * (u0 - footU) - d * footV),
      );
      strip.zIndex = (run.alongX ? depth(from + i, run.line) : depth(run.line, from + i)) + 0.3;
      strip.eventMode = "none";
      objects.addChild(strip);
    }
  }
}

/** The runs of wall between the corners and the gates. */
function wallRuns(layout: CityView["layout"]): WallRun[] {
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
        runs.push({ alongX, line, from, to: k - 1 });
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
  if (building.ownerHouseId === null) return colors.shared;
  if (building.ownerHouseId === houseId) return colors.own;
  return colors.otherRoofs[(houseIndex.get(building.ownerHouseId) ?? 0) % colors.otherRoofs.length] ?? colors.otherRoofs[0];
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

function drawSiege(objects: Container, city: CityView, siege: SiegeOverlay) {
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
    g.poly(diamond(plot.x, plot.y, 0.08)).fill({ color: 0xd9531e, alpha: 0.45 });
    // Three tongues of flame.
    for (const [dx, dy, height] of [
      [0.35, 0.45, 0.9],
      [0.6, 0.4, 1.2],
      [0.5, 0.7, 0.8],
    ] as const) {
      const base = toScreen(plot.x + dx, plot.y + dy);
      const tip = toScreen(plot.x + dx, plot.y + dy, undefined, height);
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
    g.poly(diamond(plot.x, plot.y, 0.1)).stroke({ width: 3, color: colors.shared, alpha: 0.9 });
    objects.addChild(g);
  }
}

/** Builds the whole isometric scene. Objects further back are drawn first (sorted by depth). */
export function drawCity({ city, siege, houseId, selectedPlotId, onSelectPlot, isDragging, art = NO_ART }: DrawOptions): Container {
  const { layout } = city;
  const scene = new Container();
  const ground = new Graphics();
  const objects = new Container();
  objects.sortableChildren = true;
  scene.addChild(ground, objects);

  const fort = city.fortifications;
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
  if (textured) drawGroundArt(ground, layout, art);
  else drawGroundPlaceholder(ground, layout);

  // Plot outlines; own plots in the house color, the selected one darker.
  for (const plot of city.plots) {
    const mine = plot.ownerHouseId === houseId;
    ground.poly(diamond(plot.x, plot.y, 0.02)).stroke({
      width: mine ? 2 : 1,
      // On the art, a soft light grid: readable, but quieter than the buildings.
      color: mine ? colors.own : textured ? 0xffffff : colors.border,
      alpha: mine ? 0.8 : textured ? 0.3 : 0.6,
    });
  }
  const selected = city.plots.find((p) => p.id === selectedPlotId);
  if (selected) {
    ground.poly(diamond(selected.x, selected.y, 0.04)).fill({ color: colors.text, alpha: 0.12 });
    ground.poly(diamond(selected.x, selected.y, 0.04)).stroke({ width: 3, color: colors.text });
  }

  // Gates and corner towers as sprites, where the art exists.
  const gateSprites = new Set<GateSide>();
  for (const gate of layout.gates) {
    const texture = forLevel(art.gates, fort.gates[gate.side]);
    if (!texture) continue;
    const { x, y, w, h } = gate.rect;
    const sprite = standing(texture, x + w / 2, y + h / 2, GATE_SPRITE.width, GATE_SPRITE.groundY, w < h);
    sprite.zIndex = depth(x + w - 1, y + h - 1) + 0.55;
    objects.addChild(sprite);
    gateSprites.add(gate.side);
  }
  const tower = forLevel(art.towers, fort.walls);
  const corner = (x: number, y: number) => (x === wallNear || x === wallFar) && (y === wallNear || y === wallFar);
  if (tower) {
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
    }
  }

  if (wallArt) for (const run of wallRuns(layout)) drawWallRun(objects, wallArt, run);

  // Placeholders for whatever has no art: a ring of stone blocks with gate blocks.
  for (let y = wallNear; y <= wallFar; y++) {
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

  // Plots with their buildings; each one is clickable over its whole silhouette.
  const houseIndex = new Map(city.houses.map((h, i) => [h.id, i]));
  const buildingOnPlot = new Map(city.buildings.map((b) => [b.plotId, b]));
  for (const plot of city.plots) {
    const g = new Graphics();
    g.zIndex = depth(plot.x, plot.y) + 0.5;
    const building = buildingOnPlot.get(plot.id);
    let height = 0;
    if (building) {
      const shared = building.ownerHouseId === null;
      const tint = roofColor(building, houseId, houseIndex);
      height = drawBuilding(g, plot.x, plot.y, building, tint, shared ? colors.ridgeGold : shade(tint, 0.6));
    }
    g.eventMode = "static";
    g.cursor = "pointer";
    g.hitArea = new Polygon(silhouette(plot.x, plot.y, height));
    g.on("pointertap", () => {
      if (!isDragging()) onSelectPlot(plot.id);
    });
    objects.addChild(g);
  }

  if (siege) drawSiege(objects, city, siege);
  return scene;
}
