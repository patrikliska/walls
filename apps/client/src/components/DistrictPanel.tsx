import { BALANCE, BUILDING_TYPES, RESOURCE_IDS, levelBuildTime, levelCost, type BuildingType } from "@hradby/rules";
import type { BuildingView, HouseView, PlotView } from "@hradby/shared";
import { useAtom, useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import { formatAmount, formatDuration } from "../format.ts";
import { t } from "../i18n/index.ts";
import { actionErrorAtom, cityAtom, myPlotsAtom, selectedPlotIdAtom, serverOffsetAtom } from "../state.ts";
import { useActions } from "../useGame.ts";

function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function CostList({ type, level, house }: { type: BuildingType; level: number; house: HouseView }) {
  const cost = levelCost(type, level);
  return (
    <ul className="flex flex-wrap gap-x-3 text-sm">
      {RESOURCE_IDS.filter((r) => cost[r] > 0).map((r) => (
        <li key={r} className={house.resources[r] < cost[r] ? "text-danger" : "text-text-muted"}>
          {t(`resource.${r}`)} {formatAmount(cost[r])}
        </li>
      ))}
    </ul>
  );
}

const button =
  "min-h-control rounded-md px-4 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50";

function BuildingDetail({ building, house }: { building: BuildingView; house: HouseView }) {
  const { upgrade, pending } = useActions();
  const flow = house.flows.find((f) => f.buildingId === building.id);
  const nextLevel = building.level + 1;
  const canUpgrade = building.status === "active" && building.level < BALANCE.levels.max;
  const def = BALANCE.buildings[building.type];

  return (
    <div className="flex flex-col gap-2">
      {flow && def.workers > 0 && (
        <p className="text-sm text-text-muted">
          {t("panel.staffing", { percent: Math.round(flow.staffing * 100) })} ·{" "}
          {t("panel.efficiency", { percent: Math.round(flow.efficiency * 100) })}
        </p>
      )}
      {canUpgrade ? (
        <>
          <CostList type={building.type} level={nextLevel} house={house} />
          <p className="text-sm text-text-muted">
            {t("panel.duration", { time: formatDuration(levelBuildTime(building.type, nextLevel)) })}
          </p>
          <button
            type="button"
            className={`${button} bg-own text-card hover:bg-own/90`}
            disabled={pending}
            onClick={() => void upgrade(building.id)}
          >
            {t("panel.upgrade", { level: nextLevel })}
          </button>
        </>
      ) : (
        building.level >= BALANCE.levels.max && <p className="text-sm text-text-muted">{t("panel.maxLevel")}</p>
      )}
    </div>
  );
}

function BuildOptions({ plot, house }: { plot: PlotView; house: HouseView }) {
  const { build, pending } = useActions();
  const options = BUILDING_TYPES.filter((type) => BALANCE.buildings[type].plotKind === plot.kind);
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-sm font-semibold">{t("panel.buildTitle")}</h4>
      <ul className="flex flex-col gap-2">
        {options.map((type) => (
          <li key={type} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-2">
            <div>
              <p className="font-medium">{t(`building.${type}`)}</p>
              <CostList type={type} level={1} house={house} />
              <p className="text-sm text-text-muted">
                {t("panel.duration", { time: formatDuration(levelBuildTime(type, 1)) })}
              </p>
            </div>
            <button
              type="button"
              className={`${button} bg-own text-card hover:bg-own/90`}
              disabled={pending}
              onClick={() => void build(plot.id, type)}
              aria-label={`${t("panel.build")}: ${t(`building.${type}`)}`}
            >
              {t("panel.build")}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PlotRow({
  plot,
  building,
  house,
  now,
}: {
  plot: PlotView;
  building: BuildingView | null;
  house: HouseView;
  now: number;
}) {
  const [selectedId, setSelectedId] = useAtom(selectedPlotIdAtom);
  const offset = useAtomValue(serverOffsetAtom);
  const selected = selectedId === plot.id;
  const remaining = building?.completesAt != null ? building.completesAt - (now + offset) : 0;

  return (
    <li className={`rounded-md border ${selected ? "border-text bg-card" : "border-border bg-card/60"}`}>
      <button
        type="button"
        className="flex min-h-control w-full items-center justify-between gap-2 px-3 py-2 text-left"
        aria-expanded={selected}
        onClick={() => setSelectedId(selected ? null : plot.id)}
      >
        <span>
          <span className="font-medium">{building ? t(`building.${building.type}`) : t("plot.empty")}</span>
          <span className="block text-sm text-text-muted">
            {building
              ? building.status === "active"
                ? t("panel.level", { level: building.level })
                : `${t(`status.${building.status}`)} · ${t("panel.remaining", { time: formatDuration(remaining) })}`
              : t(`plot.${plot.kind}`)}
          </span>
        </span>
        <span
          aria-hidden
          className={`h-4 w-4 shrink-0 rounded-sm ${building ? (building.status === "active" ? "bg-own" : "bg-own/40") : "border border-border"}`}
        />
      </button>
      {selected && (
        <div className="border-t border-border px-3 py-3">
          {building ? <BuildingDetail building={building} house={house} /> : <BuildOptions plot={plot} house={house} />}
        </div>
      )}
    </li>
  );
}

export function DistrictPanel({ house }: { house: HouseView }) {
  const plots = useAtomValue(myPlotsAtom);
  const city = useAtomValue(cityAtom);
  const selectedId = useAtomValue(selectedPlotIdAtom);
  const [error, setError] = useAtom(actionErrorAtom);
  const now = useNow();

  const selectedForeign =
    selectedId !== null && city?.plots.find((p) => p.id === selectedId && p.ownerHouseId !== house.id);

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <header>
        <p className="text-sm text-text-muted">{t("panel.myDistrict")}</p>
        <h2 className="text-lg font-semibold">{t(`district.${house.district}`)}</h2>
        <p className="text-sm text-text-muted">
          {t("panel.residents", { residents: house.residents, retinue: house.retinue })}
        </p>
      </header>
      {error && (
        <p role="alert" className="flex items-center justify-between gap-2 rounded-md bg-danger/10 px-3 py-2 text-danger">
          {t(error)}
          <button type="button" className="min-h-control px-2" onClick={() => setError(null)} aria-label="×">
            ×
          </button>
        </p>
      )}
      {selectedForeign && <p className="text-sm text-text-muted">{t("plot.notOwned")}</p>}
      <h3 className="text-sm font-semibold">{t("panel.plots")}</h3>
      <ul className="flex flex-col gap-2">
        {plots.map(({ plot, building }) => (
          <PlotRow key={plot.id} plot={plot} building={building} house={house} now={now} />
        ))}
      </ul>
    </section>
  );
}
