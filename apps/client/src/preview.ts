/**
 * Art preview (dev only, http://localhost:5173/preview.html): the city map filled with buildings of every kind
 * and level, without a server, to judge the art as a full city. Not part of the build.
 *
 *   ?fill=0.8       share of plots with a building
 *   ?walls=3        level of the walls and gates
 *   ?zoom=2.5       start zoomed in on the north-west district instead of the whole city
 */
import { generateCityLayout } from "@hradby/rules";
import type { BuildingView, CityView, PlotView } from "@hradby/shared";
import { MapView } from "./map/MapView.ts";
import { hash } from "./map/scenery.ts";
import * as style from "./map/style.ts";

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
  fortifications: { walls, gates: { north: walls, east: walls, south: walls, west: walls }, work: null },
};

const host = document.getElementById("map");
if (host) {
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
