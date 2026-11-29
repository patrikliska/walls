import type { HouseBuildingView, HouseView, PlotView } from "@hradby/shared";
import { useAtom, useAtomValue } from "jotai";
import type { ReactNode } from "react";
import { formatDuration } from "../format.ts";
import { armsOf } from "../heraldry.ts";
import { t } from "../i18n/index.ts";
import { myPlotsAtom, selectedPlotIdAtom } from "../state.ts";
import { useServerNow } from "../useNow.ts";
import { ArmsShield } from "./Arms.tsx";
import { Icon } from "./icons.tsx";
import { BuildingPicture, LevelPips, buildingImage } from "./PlotCard.tsx";

/** One of the house's plots as a tile: the building's picture from the map and its level, or room to build. */
function PlotTile({ plot, building, now }: { plot: PlotView; building: HouseBuildingView | null; now: number }) {
  const [selectedId, setSelectedId] = useAtom(selectedPlotIdAtom);
  const selected = selectedId === plot.id;
  const name = building ? t(`building.${building.type}`) : t("plot.empty");
  const constructing = building?.status === "constructing";
  const remaining = building?.completesAt != null ? building.completesAt - now : 0;
  const detail = building
    ? building.status === "active"
      ? t("panel.level", { level: building.level })
      : `${t(`status.${building.status}`)} · ${t("panel.remaining", { time: formatDuration(remaining) })}`
    : t(`plot.${plot.kind}`);
  const base = "relative flex min-h-[92px] flex-col items-center justify-center gap-0.5 rounded-[9px] px-1 pt-1 pb-1.5 text-center";
  return (
    <li>
      <button
        type="button"
        aria-pressed={selected}
        aria-label={`${name}, ${detail}`}
        className={
          building
            ? `${base} w-full border-[1.5px] bg-paper ${selected ? "border-own shadow-[0_0_0_2px_var(--color-own),0_2px_0_var(--color-own-dark)]" : "border-border shadow-[0_2px_0_var(--color-border)] hover:bg-white"}`
            : `${base} w-full border-[1.5px] border-dashed ${selected ? "border-own bg-own/10" : "border-border text-text-muted hover:bg-paper/60"}`
        }
        onClick={() => setSelectedId(selected ? null : plot.id)}
      >
        {building ? (
          <>
            {constructing && (
              <span className="absolute top-1 right-1 rounded-md bg-wood-dark px-1.5 text-[10.5px] font-bold text-on-wood tabular-nums">
                {formatDuration(remaining)}
              </span>
            )}
            <BuildingPicture
              src={buildingImage(building.type, building.level || 1, "own")}
              className={`h-[54px] w-[68px] ${constructing ? "opacity-70" : ""}`}
            />
            <span className="text-[12.5px] leading-tight font-semibold">{name}</span>
            {constructing ? <span className="text-[11px] text-text-muted">{t(`status.${building.status}`)}</span> : <LevelPips level={building.level} />}
          </>
        ) : (
          <>
            <span className="grid h-8 w-8 place-items-center rounded-full bg-own/12 text-own">
              <Icon name="plus" size={20} />
            </span>
            <span className="text-[12.5px] leading-tight font-semibold">{t("panel.build")}</span>
          </>
        )}
      </button>
    </li>
  );
}

function Chip({ children }: { children: ReactNode }) {
  return <span className="flex items-center gap-1.5 rounded-full bg-wood/12 py-1 pr-2.5 pl-1.5 text-[13px] font-semibold">{children}</span>;
}

/**
 * The house's district (M10): its arms and name, its people at a glance, and its plots in town and outside the
 * walls as tiles with the buildings' pictures. Choosing a tile selects the plot on the map, where its card opens.
 */
export function DistrictPanel({ house }: { house: HouseView }) {
  const plots = useAtomValue(myPlotsAtom);
  const now = useServerNow();
  const building = house.buildings.filter((b) => b.status === "constructing").length;
  const groups = [
    { key: "panel.cityPlots", items: plots.filter(({ plot }) => plot.kind === "city") },
    { key: "panel.ruralPlots", items: plots.filter(({ plot }) => plot.kind === "rural") },
  ] as const;
  return (
    <section className="flex flex-col gap-3">
      <header className="flex items-center gap-3">
        <ArmsShield arms={armsOf(house.id, "own")} size={38} />
        <div className="grid">
          <span className="text-xs font-semibold tracking-wide text-text-muted uppercase">{t("panel.myDistrict")}</span>
          <h2 className="font-display text-xl leading-tight font-extrabold">{house.name}</h2>
          <span className="text-sm text-text-muted">{t(`district.${house.district}`)}</span>
        </div>
      </header>
      <div className="flex flex-wrap gap-1.5">
        <Chip>
          <Icon name="people" size={20} />
          {t("panel.working", { residents: house.residents, workers: house.workers })}
        </Chip>
        <Chip>
          <Icon name="helmet" size={20} />
          {t("panel.retinueShort", { retinue: house.retinue })}
        </Chip>
        {building > 0 && (
          <Chip>
            <Icon name="hammer" size={20} />
            {t("panel.builds", { count: building })}
          </Chip>
        )}
      </div>
      {groups.map(
        (group) =>
          group.items.length > 0 && (
            <div key={group.key} className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between">
                <h3 className="font-display text-base font-extrabold">{t(group.key)}</h3>
                <span className="text-xs text-text-muted">{t("panel.plotCount", { count: group.items.length })}</span>
              </div>
              <ul className="grid grid-cols-3 gap-2">
                {group.items.map(({ plot, building: b }) => (
                  <PlotTile key={plot.id} plot={plot} building={b} now={now} />
                ))}
              </ul>
            </div>
          ),
      )}
    </section>
  );
}
