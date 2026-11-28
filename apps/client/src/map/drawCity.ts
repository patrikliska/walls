import type { GateSide } from "@hradby/rules";
import type { BuildingView, CityView } from "@hradby/shared";
import { Container, Graphics, Polygon } from "pixi.js";
import { colors } from "../theme.ts";
import { box, depth, diamond, roof, silhouette, toScreen } from "./iso.ts";
import { FORTIFICATION_GROWTH, GATE_HEIGHT, WALL_HEIGHT, shade, shapeAt } from "./style.ts";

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
export function drawCity({ city, siege, houseId, selectedPlotId, onSelectPlot, isDragging }: DrawOptions): Container {
  const { layout } = city;
  const scene = new Container();
  const ground = new Graphics();
  const objects = new Container();
  objects.sortableChildren = true;
  scene.addChild(ground, objects);

  const square = layout.square;
  const fort = city.fortifications;
  const wallHeight = WALL_HEIGHT * (1 + FORTIFICATION_GROWTH * (fort.walls - 1));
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

  // Ground: every cell is a diamond, with a light checker for texture.
  for (let y = 0; y < layout.size; y++) {
    for (let x = 0; x < layout.size; x++) {
      const inside = inRect(x, y, layout.inner);
      const street = layout.streets.some((s) => inRect(x, y, s));
      let color: number = inside ? colors.city : colors.rural;
      if (street) color = colors.street;
      if (inRect(x, y, square)) color = colors.square;
      if ((x + y) % 2 === 1) color = shade(color, 0.97);
      ground.poly(diamond(x, y)).fill(color);
    }
  }

  // Plot outlines; own plots in the house color, the selected one darker.
  for (const plot of city.plots) {
    const mine = plot.ownerHouseId === houseId;
    ground.poly(diamond(plot.x, plot.y, 0.02)).stroke({
      width: mine ? 2 : 1,
      color: mine ? colors.own : colors.border,
      alpha: mine ? 0.8 : 0.6,
    });
  }
  const selected = city.plots.find((p) => p.id === selectedPlotId);
  if (selected) {
    ground.poly(diamond(selected.x, selected.y, 0.04)).fill({ color: colors.text, alpha: 0.12 });
    ground.poly(diamond(selected.x, selected.y, 0.04)).stroke({ width: 3, color: colors.text });
  }

  // Walls and gates: a ring of stone blocks around the inner city.
  for (let y = wallNear; y <= wallFar; y++) {
    for (let x = wallNear; x <= wallFar; x++) {
      const onRing = x === wallNear || x === wallFar || y === wallNear || y === wallFar;
      if (!onRing) continue;
      const g = new Graphics();
      g.eventMode = "none";
      g.zIndex = depth(x, y);
      const side = gateSideOf.get(`${x},${y}`);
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
