import type { CityView } from "@hradby/shared";
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n/index.ts";
import type { SiegeOverlay } from "../map/drawCity.ts";
import { MapView, ZOOM_STEP } from "../map/MapView.ts";

interface CityMapProps {
  city: CityView;
  siege?: SiegeOverlay | null;
  /** A grid point to move the view to, e.g. the attacked gate during a replay. */
  focus?: { x: number; y: number } | null;
  houseId: string;
  selectedPlotId: string | null;
  onSelectPlot: (plotId: string) => void;
}

const control =
  "flex h-11 w-11 items-center justify-center rounded-md border border-border bg-card text-lg font-semibold text-text shadow-sm hover:bg-bg";

/** The city plan in isometric view. The map only displays server state. */
export function CityMap({ city, siege = null, focus = null, houseId, selectedPlotId, onSelectPlot }: CityMapProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<MapView | null>(null);
  const [domains, setDomains] = useState(false);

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
    view?.setScene({ city, siege, houseId, selectedPlotId, onSelectPlot, domains });
  }, [view, city, siege, houseId, selectedPlotId, onSelectPlot, domains]);

  useEffect(() => {
    if (focus) view?.focusOn(focus.x, focus.y);
  }, [view, focus]);

  return (
    <div className="relative h-full min-h-80 w-full">
      <div ref={hostRef} className="h-full w-full" role="img" aria-label={t("city.map")} />
      <div className="absolute bottom-2 left-2 flex flex-col items-start gap-2">
        {domains && (
          <ul aria-label={t("map.domainsLegend")} className="flex flex-col gap-1 rounded-md border border-border bg-card/95 p-2 text-xs shadow-sm">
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
        <button
          type="button"
          aria-pressed={domains}
          className={`min-h-control rounded-md border border-border px-3 text-sm font-medium shadow-sm ${domains ? "bg-text text-card" : "bg-card text-text hover:bg-bg"}`}
          onClick={() => setDomains((on) => !on)}
        >
          {t("map.domains")}
        </button>
      </div>
      <div className="absolute right-2 bottom-2 flex flex-col gap-2">
        <button type="button" className={control} aria-label={t("map.zoomIn")} onClick={() => view?.zoom(ZOOM_STEP)}>
          +
        </button>
        <button type="button" className={control} aria-label={t("map.zoomOut")} onClick={() => view?.zoom(1 / ZOOM_STEP)}>
          −
        </button>
        <button type="button" className={control} aria-label={t("map.reset")} onClick={() => view?.reset()}>
          ⤢
        </button>
      </div>
    </div>
  );
}
