import type { CityView } from "@hradby/shared";
import { useSetAtom } from "jotai";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../i18n/index.ts";
import type { SiegeOverlay } from "../map/drawCity.ts";
import { MapView, ZOOM_STEP } from "../map/MapView.ts";
import { plotAnchorAtom } from "../state.ts";
import { Icon, type IconName } from "./icons.tsx";

interface CityMapProps {
  city: CityView;
  siege?: SiegeOverlay | null;
  /** A grid point to move the view to, e.g. the attacked gate during a replay. */
  focus?: { x: number; y: number } | null;
  houseId: string;
  selectedPlotId: string | null;
  onSelectPlot: (plotId: string) => void;
  /** Pixels at the map's bottom under a panel (a phone's sheet); the view centres above them. */
  insetBottom?: number;
}

/** A round wooden button on the map (M10). */
export function MapButton({
  icon,
  label,
  pressed,
  onClick,
  children,
}: {
  icon: IconName;
  label: string;
  pressed?: boolean;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className={`grid h-11 w-11 place-items-center rounded-[10px] ${pressed ? "bg-card text-text shadow-[0_2px_0_var(--color-border),0_0_0_2px_var(--color-wood-dark)]" : "wood-button"}`}
      onClick={onClick}
    >
      <Icon name={icon} size={24} />
      {children}
    </button>
  );
}

/** The city plan in isometric view. The map only displays server state. */
export function CityMap({ city, siege = null, focus = null, houseId, selectedPlotId, onSelectPlot, insetBottom = 0 }: CityMapProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<MapView | null>(null);
  const [domains, setDomains] = useState(false);
  const setAnchor = useSetAtom(plotAnchorAtom);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const instance = new MapView(host);
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(host);
    setView(instance);
    return () => {
      observer.disconnect();
      instance.destroy();
    };
  }, []);

  useEffect(() => {
    view?.setInset(insetBottom);
  }, [view, insetBottom]);

  useEffect(() => {
    view?.setScene({ city, siege, houseId, selectedPlotId, onSelectPlot, domains });
  }, [view, city, siege, houseId, selectedPlotId, onSelectPlot, domains]);

  // The selected plot's place on the screen, for its card over the map; kept up as the map moves.
  useEffect(() => {
    const plot = city.plots.find((p) => p.id === selectedPlotId);
    if (!view || !plot) {
      setAnchor(null);
      return;
    }
    const update = () => setAnchor(view.plotPoint(plot.x, plot.y, 0.5));
    update();
    const stop = view.onViewChange(update);
    return () => {
      stop();
      setAnchor(null);
    };
  }, [view, city, selectedPlotId, setAnchor]);

  useEffect(() => {
    if (focus) view?.focusOn(focus.x, focus.y);
  }, [view, focus]);

  return (
    <div className="relative h-full w-full">
      <div ref={hostRef} className="h-full w-full" role="img" aria-label={t("city.map")} />
      {/* Under the switch between the city and the region, clear of the panels that rise from below. */}
      <div className="absolute top-[68px] left-3 flex flex-col items-start gap-2">
        {domains && (
          <ul aria-label={t("map.domainsLegend")} className="parchment flex flex-col gap-1 rounded-md p-2 text-xs">
            {(
              [
                ["map.domainsMine", "bg-own"],
                ["map.domainsShared", "bg-shared"],
                ["map.domainsNpc", "bg-[#8e918b]"],
              ] as const
            ).map(([key, swatch]) => (
              <li key={key} className="flex items-center gap-2">
                <span className={`inline-block h-3 w-3 rounded-sm ${swatch}`} aria-hidden="true" />
                {t(key)}
              </li>
            ))}
          </ul>
        )}
        <MapButton icon="plus" label={t("map.zoomIn")} onClick={() => view?.zoom(ZOOM_STEP)} />
        <MapButton icon="minus" label={t("map.zoomOut")} onClick={() => view?.zoom(1 / ZOOM_STEP)} />
        <MapButton icon="home" label={t("map.home")} onClick={() => view?.home()} />
        <MapButton icon="whole" label={t("map.reset")} onClick={() => view?.reset()} />
        <MapButton icon="banner" label={t("map.domains")} pressed={domains} onClick={() => setDomains((on) => !on)} />
      </div>
    </div>
  );
}
