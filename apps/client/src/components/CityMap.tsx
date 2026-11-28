import type { CityView } from "@hradby/shared";
import { Application, Container, Graphics } from "pixi.js";
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n/index.ts";
import { colors } from "../theme.ts";

interface CityMapProps {
  city: CityView;
  houseId: string;
  selectedPlotId: string | null;
  onSelectPlot: (plotId: string) => void;
}

/** The city plan seen from above, drawn with PixiJS. The map only displays server state. */
export function CityMap({ city, houseId, selectedPlotId, onSelectPlot }: CityMapProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [app, setApp] = useState<Application | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const instance = new Application();
    let destroyed = false;
    let initialized = false;

    void instance
      .init({ resizeTo: host, background: colors.bg, antialias: true, autoDensity: true, resolution: window.devicePixelRatio })
      .then(() => {
        initialized = true;
        if (destroyed) {
          instance.destroy(true, { children: true });
          return;
        }
        host.appendChild(instance.canvas);
        setApp(instance);
      });

    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(host);

    return () => {
      destroyed = true;
      observer.disconnect();
      if (initialized) instance.destroy(true, { children: true });
      setApp(null);
    };
  }, []);

  useEffect(() => {
    if (!app || size.width === 0 || size.height === 0) return;
    app.renderer.resize(size.width, size.height);
    for (const child of app.stage.removeChildren()) child.destroy({ children: true });
    app.stage.addChild(drawCity(city, houseId, selectedPlotId, onSelectPlot, size.width, size.height));
  }, [app, city, houseId, selectedPlotId, onSelectPlot, size]);

  return <div ref={hostRef} className="h-full min-h-80 w-full" role="img" aria-label={t("city.map")} />;
}

function drawCity(
  city: CityView,
  houseId: string,
  selectedPlotId: string | null,
  onSelectPlot: (plotId: string) => void,
  width: number,
  height: number,
): Container {
  const { layout } = city;
  const tile = Math.max(4, Math.floor(Math.min(width, height) / layout.size));
  const root = new Container();
  root.x = Math.floor((width - tile * layout.size) / 2);
  root.y = Math.floor((height - tile * layout.size) / 2);

  const ground = new Graphics();
  ground.rect(0, 0, layout.size * tile, layout.size * tile).fill(colors.rural);
  ground.rect(layout.inner.x * tile, layout.inner.y * tile, layout.inner.w * tile, layout.inner.h * tile).fill(colors.city);
  for (const s of layout.streets) ground.rect(s.x * tile, s.y * tile, s.w * tile, s.h * tile).fill(colors.street);
  const sq = layout.square;
  ground.rect(sq.x * tile, sq.y * tile, sq.w * tile, sq.h * tile).fill(colors.square);
  // Walls: a ring one plot thick around the inner city.
  const w = { x: layout.inner.x - 1, y: layout.inner.y - 1, size: layout.inner.w + 2 };
  ground
    .rect(w.x * tile + tile / 4, w.y * tile + tile / 4, w.size * tile - tile / 2, w.size * tile - tile / 2)
    .stroke({ width: tile / 2, color: colors.wall });
  for (const gate of layout.gates) {
    const r = gate.rect;
    ground.rect(r.x * tile, r.y * tile, r.w * tile, r.h * tile).fill(colors.gate);
  }
  root.addChild(ground);

  const ownerIndex = new Map(city.houses.map((h, i) => [h.id, i]));
  const buildingOnPlot = new Map(city.buildings.map((b) => [b.plotId, b]));

  for (const plot of city.plots) {
    const g = new Graphics();
    const x = plot.x * tile;
    const y = plot.y * tile;
    const mine = plot.ownerHouseId === houseId;
    g.rect(x + 0.5, y + 0.5, tile - 1, tile - 1).stroke({ width: 1, color: colors.border, alpha: 0.8 });

    const building = buildingOnPlot.get(plot.id);
    if (building) {
      const roof =
        building.ownerHouseId === null
          ? colors.shared
          : building.ownerHouseId === houseId
            ? colors.own
            : colors.otherRoofs[(ownerIndex.get(building.ownerHouseId) ?? 0) % colors.otherRoofs.length];
      const inset = Math.max(1, tile * 0.14);
      const alpha = building.status === "constructing" ? 0.4 : 1;
      g.rect(x + inset, y + inset, tile - 2 * inset, tile - 2 * inset).fill({ color: roof ?? colors.own, alpha });
      const ridge = building.ownerHouseId === null ? colors.ridgeGold : colors.text;
      g.moveTo(x + inset, y + tile / 2)
        .lineTo(x + tile - inset, y + tile / 2)
        .stroke({ width: Math.max(1, tile * 0.06), color: ridge, alpha: building.ownerHouseId === null ? 1 : 0.35 * alpha });
    }

    if (mine) {
      g.rect(x + 1, y + 1, tile - 2, tile - 2).stroke({ width: 2, color: colors.own, alpha: 0.7 });
    }
    if (plot.id === selectedPlotId) {
      g.rect(x + 1, y + 1, tile - 2, tile - 2).stroke({ width: 3, color: colors.text });
    }

    g.eventMode = "static";
    g.cursor = "pointer";
    g.hitArea = { contains: (px: number, py: number) => px >= x && px < x + tile && py >= y && py < y + tile };
    g.on("pointertap", () => onSelectPlot(plot.id));
    root.addChild(g);
  }

  return root;
}
