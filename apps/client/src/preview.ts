/**
 * Art preview (dev only, http://localhost:5173/preview.html): the city map filled with buildings of every kind
 * and level, without a server, to judge the art as a full city. Not part of the build.
 *
 *   ?fill=0.8       share of plots with a building
 *   ?walls=3        level of the walls and gates
 *   ?zoom=2.5       start zoomed in on the north-west district instead of the whole city
 *   ?scene=gates    every gatehouse where it meets the wall, all levels side by side (see gateScene)
 *   ?scene=levels   the same corner of the city with every building at level 1 to 5 (see levelScene)
 *   ?scene=estates  estates of every shape, coloured by domains, and a camp without walls (see estateScene)
 *   ?scene=town     a city settled by the real rules, house by house, in either layout (see townScene)
 */
import { generateCityLayout, npcEstates, pickStartingPlots, type CityLayoutKind } from "@hradby/rules";
import type { BuildingView, CityView, PlotView } from "@hradby/shared";
import { Application, Graphics, Text } from "pixi.js";
import { loadMapArt } from "./map/art.ts";
import { buildingCells, drawCity, gatePlacement } from "./map/drawCity.ts";
import { diamond, toScreen } from "./map/iso.ts";
import { MapView } from "./map/MapView.ts";
import { hash } from "./map/scenery.ts";
import * as style from "./map/style.ts";
import { buildingFoot } from "./map/style.ts";

const params = new URLSearchParams(location.search);
const fill = Number(params.get("fill") ?? 0.8);
const walls = Number(params.get("walls") ?? 1);

const layout = generateCityLayout();
const houses = [0, 1, 2, 3].map((d) => ({ id: `house-${d}`, name: `Rod ${d}`, district: d as 0 | 1 | 2 | 3 }));
const CITY = ["home", "home", "home", "mill", "bakery", "smelter", "armory", "warehouse"] as const;
const RURAL = ["field", "field", "sawmill", "quarry", "mine"] as const;
const SHARED = ["town_hall", "granary", "market", "barracks"] as const;

const plots: PlotView[] = layout.plots.map((p, i) => ({
  id: `plot-${i}`,
  x: p.x,
  y: p.y,
  kind: p.kind,
  district: p.district,
  ownerHouseId: `house-${p.district}`,
}));
const center = layout.size / 2;
const buildings: BuildingView[] = [];
const sharedLeft = [...SHARED];
for (const plot of plots) {
  if (hash(plot.x, plot.y, 1) >= fill) continue;
  const nearSquare = Math.abs(plot.x + 0.5 - center) < 4 && Math.abs(plot.y + 0.5 - center) < 4;
  const shared = plot.kind === "city" && nearSquare ? sharedLeft.shift() : undefined;
  const kinds = plot.kind === "rural" ? RURAL : CITY;
  buildings.push({
    id: `b-${plot.id}`,
    plotId: plot.id,
    ownerHouseId: shared ? null : plot.ownerHouseId,
    type: shared ?? kinds[Math.floor(hash(plot.x, plot.y, 2) * kinds.length)] ?? "home",
    level: 1 + Math.floor(hash(plot.x, plot.y, 3) * 5),
    status: hash(plot.x, plot.y, 4) < 0.05 ? "constructing" : "active",
    completesAt: null,
  } as BuildingView);
}

const city: CityView = {
  id: "preview",
  name: "Náhled",
  state: "peace",
  overlord: null,
  layout,
  plots,
  buildings,
  houses,
  npcs: [],
  fortifications: { walls, gates: { north: walls, east: walls, south: walls, west: walls }, work: null },
  camp: null,
};

/**
 * ?scene=gates: every gatehouse where it meets the wall, levels 1 to 5 across, the south gate (wall along x) and
 * the east gate (wall along y, mirrored) down, each with its neighbouring rural plots built up. Red dots mark the
 * grid points the towers' feet must stand on, so a misplaced gate shows at once. redraw() after changing style.
 */
async function gateScene(host: HTMLElement) {
  const app = new Application();
  await app.init({ resizeTo: host, background: 0x3f6b2c, antialias: true, resolution: devicePixelRatio, autoDensity: true });
  host.appendChild(app.canvas);
  const art = await loadMapArt(() => draw());
  const zoom = Number(params.get("zoom") ?? 2.4);
  const sides = ["south", "east"] as const;
  function draw() {
    for (const child of app.stage.removeChildren()) child.destroy({ children: true });
    const cw = app.screen.width / 5;
    const ch = app.screen.height / sides.length;
    sides.forEach((side, row) => {
      for (let level = 1; level <= 5; level++) {
        const scene = drawCity({
          city: { ...city, fortifications: { walls: level, gates: { north: level, east: level, south: level, west: level }, work: null } },
          houseId: "house-0",
          selectedPlotId: null,
          onSelectPlot: () => {},
          isDragging: () => false,
          art,
        });
        const gate = layout.gates.find((g) => g.side === side);
        if (!gate) continue;
        const place = gatePlacement(gate);
        const dots = new Graphics();
        for (const p of [place.left, place.right]) {
          const s = toScreen(p.x, p.y);
          dots.circle(s.x, s.y, 2.2).fill(0xff0033);
        }
        dots.zIndex = 1e6;
        scene.addChild(dots);
        const focus = toScreen(gate.rect.x + gate.rect.w / 2, gate.rect.y + gate.rect.h / 2, undefined, 0.8);
        const x0 = (level - 1) * cw;
        const y0 = row * ch;
        scene.scale.set(zoom);
        scene.position.set(x0 + cw / 2 - focus.x * zoom, y0 + ch / 2 - focus.y * zoom);
        const mask = new Graphics().rect(x0, y0, cw - 2, ch - 2).fill(0xffffff);
        scene.mask = mask;
        const label = new Text({ text: `${side} ${level}`, style: { fill: 0xffffff, fontSize: 14 } });
        label.position.set(x0 + 6, y0 + 4);
        app.stage.addChild(mask, scene, label);
      }
    });
  }
  draw();
  Object.assign(window, { style, redraw: draw });
}

/**
 * ?scene=levels: how buildings grow. Five panels, levels 1 to 5, each the same part of the city with every plot
 * built up and every building at that level: the top row a corner of the town by the square (houses' and shared
 * buildings), the bottom row the rural plots before the west gate. Thin white lines outline the plots, yellow
 * ones the footprint each building's image should stand on, so a sprite that overflows its plot shows at once.
 * ?roofs=1 shows other houses' roofs, ?lines=0 hides the outlines.
 */
async function levelScene(host: HTMLElement) {
  const app = new Application();
  await app.init({ resizeTo: host, background: 0x3f6b2c, antialias: true, resolution: devicePixelRatio, autoDensity: true });
  host.appendChild(app.canvas);
  const art = await loadMapArt(() => draw());
  const zoom = Number(params.get("zoom") ?? 1.9);
  const sq = layout.square;
  const west = layout.gates.find((g) => g.side === "west");
  const focuses = [
    { x: sq.x - 1.5, y: sq.y - 1.5 },
    { x: (west?.rect.x ?? 0) + 0.5, y: (west?.rect.y ?? 0) - 2 },
  ];
  const sharedLeft = [...SHARED];
  const full: BuildingView[] = plots.map((plot) => {
    const near = Math.abs(plot.x + 0.5 - center) < 3.2 && Math.abs(plot.y + 0.5 - center) < 3.2;
    const shared = plot.kind === "city" && near ? sharedLeft.shift() : undefined;
    const kinds = plot.kind === "rural" ? RURAL : CITY;
    return {
      id: `b-${plot.id}`,
      plotId: plot.id,
      ownerHouseId: shared ? null : plot.ownerHouseId,
      type: shared ?? kinds[Math.floor(hash(plot.x, plot.y, 2) * kinds.length)] ?? "home",
      level: 1,
      status: "active",
      completesAt: null,
    } as BuildingView;
  });
  const roofs = params.get("roofs") === "1";
  const outlines = params.get("lines") !== "0";
  function draw() {
    for (const child of app.stage.removeChildren()) child.destroy({ children: true });
    const cw = app.screen.width / 5;
    const ch = app.screen.height / focuses.length;
    focuses.forEach((focusCell, row) => {
      for (let level = 1; level <= 5; level++) {
        const buildings = full.map((b) => ({ ...b, level }));
        const scene = drawCity({
          city: { ...city, buildings },
          houseId: roofs ? "house-1" : "house-0",
          selectedPlotId: null,
          onSelectPlot: () => {},
          isDragging: () => false,
          art,
        });
        const lines = new Graphics();
        for (const b of buildings) {
          const plot = plots.find((p) => p.id === b.plotId);
          if (!plot) continue;
          lines.poly(diamond(plot.x, plot.y, 0)).stroke({ width: 0.6, color: 0xffffff, alpha: 0.7 });
          const w = buildingCells(b);
          const lo = buildingFoot(w) - w;
          const c = [
            toScreen(plot.x + lo, plot.y + lo),
            toScreen(plot.x + lo + w, plot.y + lo),
            toScreen(plot.x + lo + w, plot.y + lo + w),
            toScreen(plot.x + lo, plot.y + lo + w),
          ];
          lines.poly(c.flatMap((p) => [p.x, p.y])).stroke({ width: 0.8, color: 0xffe14d, alpha: 0.9 });
        }
        lines.zIndex = 1e6;
        if (outlines) scene.addChild(lines);
        const focus = toScreen(focusCell.x, focusCell.y);
        const x0 = (level - 1) * cw;
        const y0 = row * ch;
        scene.scale.set(zoom);
        scene.position.set(x0 + cw / 2 - focus.x * zoom, y0 + ch / 2 - focus.y * zoom);
        const mask = new Graphics().rect(x0, y0, cw - 2, ch - 2).fill(0xffffff);
        scene.mask = mask;
        const label = new Text({ text: `úroveň ${level}`, style: { fill: 0xffffff, fontSize: 14 } });
        label.position.set(x0 + 6, y0 + 4);
        app.stage.addChild(mask, scene, label);
      }
    });
  }
  draw();
  Object.assign(window, { style, redraw: draw });
}

/**
 * ?scene=estates: how a city grows and how estates look (M8). The town and the land before the west gate split
 * among eight houses in groups of plots of every shape (pairs, rows, L shapes, blocks, a ring round a foreign
 * plot), with free plots between them. Top row: the west gate with no fortifications, a palisade, stone walls,
 * walls with the moat; bottom row: estates in the town with their banners, and the town coloured by domains.
 * ?own=house-3 picks the own house.
 */
async function estateScene(host: HTMLElement) {
  const app = new Application();
  await app.init({ resizeTo: host, background: 0x3f6b2c, antialias: true, resolution: devicePixelRatio, autoDensity: true });
  host.appendChild(app.canvas);
  // One redraw per frame however many sprites finish loading in it.
  let queued = false;
  const art = await loadMapArt(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      draw();
    });
  });
  const zoom = Number(params.get("zoom") ?? 1.7);
  const own = params.get("own") ?? "house-0";
  const owners = Array.from({ length: 8 }, (_, i) => ({ id: `house-${i}`, name: `Rod ${["Vydrů", "Sousedů", "Kupců", "Sládků", "Mlynářů", "Kovářů", "Tesařů", "Rybářů"][i]}`, district: (i % 4) as 0 | 1 | 2 | 3 }));
  // Blocks of 3 × 2 plots, each given to a house; some plots stay free, so the estates take many shapes.
  const split: PlotView[] = plots.map((p) => {
    const block = `${Math.floor(p.x / 3)},${Math.floor(p.y / 2)}`;
    const [bx = 0, by = 0] = block.split(",").map(Number);
    const free = hash(p.x, p.y, 17) < 0.2;
    return { ...p, ownerHouseId: free ? null : `house-${Math.floor(hash(bx, by, 23) * owners.length)}` };
  });
  // A ring of eight plots round a foreign one, just north-west of the square.
  const sq = layout.square;
  for (const p of split) {
    const dx = p.x - (sq.x - 4);
    const dy = p.y - (sq.y - 3);
    if (dx >= 0 && dx < 3 && dy >= 0 && dy < 3) p.ownerHouseId = dx === 1 && dy === 1 ? "house-5" : own;
  }
  const sharedLeft = [...SHARED];
  const built = (level: number): BuildingView[] =>
    split.flatMap((plot) => {
      if (!plot.ownerHouseId && !(plot.kind === "city" && Math.abs(plot.x + 0.5 - center) < 3.2 && Math.abs(plot.y + 0.5 - center) < 3.2)) return [];
      if (hash(plot.x, plot.y, 29) < 0.18) return [];
      const shared = !plot.ownerHouseId ? sharedLeft[(plot.x + plot.y) % sharedLeft.length] : undefined;
      const kinds = plot.kind === "rural" ? RURAL : CITY;
      return [
        {
          id: `b-${plot.id}`,
          plotId: plot.id,
          ownerHouseId: plot.ownerHouseId,
          type: shared ?? kinds[Math.floor(hash(plot.x, plot.y, 2) * kinds.length)] ?? "home",
          level,
          status: "active",
          completesAt: null,
        } as BuildingView,
      ];
    });
  const west = layout.gates.find((g) => g.side === "west");
  const town = { x: sq.x - 2.5, y: sq.y - 2.5 };
  const gateView = { x: (west?.rect.x ?? 0) + 1.5, y: (west?.rect.y ?? 0) - 1.5 };
  const panels = [
    { label: "začátek: bez opevnění (0)", focus: gateView, level: 1, domains: false, walls: 0 },
    { label: "palisáda (1)", focus: gateView, level: 2, domains: false, walls: 1 },
    { label: "kamenné hradby (2)", focus: gateView, level: 3, domains: false, walls: 2 },
    { label: "hradby a příkop (3)", focus: gateView, level: 4, domains: false, walls: 3 },
    { label: "panství: společný dvůr a korouhev s erbem", focus: town, level: 2, domains: false, walls: 2 },
    { label: "mapa podle rodů", focus: town, level: 2, domains: true, walls: 2 },
  ];
  function draw() {
    for (const child of app.stage.removeChildren()) child.destroy({ children: true });
    const cols = 3;
    // Six panels: three across, two down.
    const cw = app.screen.width / cols;
    const ch = app.screen.height / Math.ceil(panels.length / cols);
    panels.forEach((panel, i) => {
      const scene = drawCity({
        city: {
          ...city,
          houses: owners,
          plots: split,
          buildings: built(panel.level),
          fortifications: { walls: panel.walls, gates: { north: panel.walls, east: panel.walls, south: panel.walls, west: panel.walls }, work: null },
        },
        houseId: own,
        selectedPlotId: null,
        onSelectPlot: () => {},
        isDragging: () => false,
        art,
        domains: panel.domains,
      });
      const focus = toScreen(panel.focus.x, panel.focus.y);
      const x0 = (i % cols) * cw;
      const y0 = Math.floor(i / cols) * ch;
      scene.scale.set(zoom);
      scene.position.set(x0 + cw / 2 - focus.x * zoom, y0 + ch / 2 - focus.y * zoom);
      const mask = new Graphics().rect(x0, y0, cw - 2, ch - 2).fill(0xffffff);
      scene.mask = mask;
      const label = new Text({ text: panel.label, style: { fill: 0xffffff, fontSize: 14, stroke: { color: 0x000000, width: 3 } } });
      label.position.set(x0 + 6, y0 + 4);
      app.stage.addChild(mask, scene, label);
    });
  }
  draw();
  Object.assign(window, { style, redraw: draw });
}

/**
 * ?scene=town: a city as players would settle it (M9 preview). Its NPC houses first, then `houses` houses one by
 * one into the district with the fewest, each on the starting plots the rules give it (in the blocks layout one
 * row of a block), with a home and two workshops in town and two rural buildings, at levels from a hash; the four
 * shared buildings on the free plots nearest the square.
 *   ?layout=blocks|classic  ?houses=30  ?walls=2  ?whole=1 (the whole city)  ?at=x,y (grid point to centre)
 *   ?lane=0.34 (lane width in cells)  ?own=3 (which house is the viewer's)  ?domains=1
 */
async function townScene(host: HTMLElement) {
  const kind = (params.get("layout") ?? "blocks") as CityLayoutKind;
  const count = Number(params.get("houses") ?? 30);
  const lane = params.get("lane");
  if (lane) style.LANE.width = Number(lane);
  const town = generateCityLayout(kind);
  const townPlots: PlotView[] = town.plots.map((p, i) => ({ id: `t-${i}`, x: p.x, y: p.y, kind: p.kind, district: p.district, ownerHouseId: null }));
  const at = new Map(townPlots.map((p) => [`${p.x},${p.y}`, p]));
  const taken = new Set<string>();
  const built: BuildingView[] = [];
  const build = (plot: PlotView, type: BuildingView["type"], level: number, owner: string | null, npc?: string) =>
    built.push({ id: `b-${plot.id}`, plotId: plot.id, ownerHouseId: owner, npcHouseId: npc ?? null, type, level, status: "active", completesAt: null } as BuildingView);
  const npcs = npcEstates(town).map((estate, i) => {
    const id = `npc-${i}`;
    for (const { plot: spec, type, level } of estate.plots) {
      const plot = at.get(`${spec.x},${spec.y}`);
      if (!plot) continue;
      plot.npcHouseId = id;
      taken.add(`${spec.x},${spec.y}`);
      build(plot, type, level + 1, null, id);
    }
    return { id, name: estate.name, district: estate.district };
  });
  const names = ["Vydrů", "Sousedů", "Kupců", "Sládků", "Mlynářů", "Kovářů", "Tesařů", "Rybářů", "Zvonařů", "Tkalců"];
  const townHouses = Array.from({ length: count }, (_, i) => ({ id: `house-${i}`, name: `Rod ${names[i % names.length]}${i >= names.length ? ` ${Math.floor(i / names.length) + 1}` : ""}`, district: (i % 4) as 0 | 1 | 2 | 3 }));
  for (const house of townHouses) {
    const picked = pickStartingPlots(town, house.district, taken);
    let city = 0;
    let rural = 0;
    for (const spec of picked) {
      taken.add(`${spec.x},${spec.y}`);
      const plot = at.get(`${spec.x},${spec.y}`);
      if (!plot) continue;
      plot.ownerHouseId = house.id;
      const level = 1 + Math.floor(hash(plot.x, plot.y, 3) * 5);
      if (spec.kind === "city") build(plot, city++ === 0 ? "home" : (CITY[Math.floor(hash(plot.x, plot.y, 2) * CITY.length)] ?? "home"), level, house.id);
      else build(plot, RURAL[(rural++ + Math.floor(hash(plot.x, plot.y, 5) * 3)) % RURAL.length] ?? "field", level, house.id);
    }
  }
  const c = town.size / 2;
  const nearest = townPlots
    .filter((p) => p.kind === "city" && !taken.has(`${p.x},${p.y}`))
    .toSorted((a, b) => Math.max(Math.abs(a.x + 0.5 - c), Math.abs(a.y + 0.5 - c)) - Math.max(Math.abs(b.x + 0.5 - c), Math.abs(b.y + 0.5 - c)) || a.y - b.y || a.x - b.x);
  SHARED.forEach((type, i) => {
    const plot = nearest[i];
    if (plot) build(plot, type, 2, null);
  });
  const level = walls;
  const view: CityView = {
    ...city,
    layout: town,
    plots: townPlots,
    buildings: built,
    houses: townHouses,
    npcs,
    fortifications: { walls: level, gates: { north: level, east: level, south: level, west: level }, work: null },
  };
  const own = `house-${params.get("own") ?? "0"}`;
  const map = new MapView(host);
  map.setScene({ city: view, houseId: own, selectedPlotId: null, onSelectPlot: () => {}, domains: params.get("domains") === "1" });
  // The map opens on the viewer's own district, as in the game; ?whole=1 shows the whole city, ?at=x,y centres a
  // grid point. Set once the map is ready.
  const focus = params.get("at")?.split(",").map(Number);
  setTimeout(() => {
    if (params.get("whole") === "1") map.reset();
    else if (focus) map.focusOn(focus[0] ?? c, focus[1] ?? c);
  }, 2500);
  window.addEventListener("resize", () => map.resize());
  Object.assign(window, { map, style, view, plotsInTown: town.plots.filter((p) => p.kind === "city").length });
}

const host = document.getElementById("map");
if (host && params.get("scene") === "town") void townScene(host);
else if (host && params.get("scene") === "estates") void estateScene(host);
else if (host && params.get("scene") === "gates") void gateScene(host);
else if (host && params.get("scene") === "levels") void levelScene(host);
else if (host) {
  const map = new MapView(host);
  let selected: string | null = null;
  const draw = () =>
    map.setScene({
      city,
      houseId: "house-0",
      selectedPlotId: selected,
      onSelectPlot: (id) => {
        selected = id;
        draw();
      },
    });
  draw();
  window.addEventListener("resize", () => map.resize());
  // From the console: map.reset(), map.zoom(2), map.focusOn(12, 12); change style.WALL_TILE.height, then redraw().
  Object.assign(window, { map, style, redraw: draw });
}
