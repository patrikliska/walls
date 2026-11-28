import {
  BALANCE,
  BUILDING_TYPES,
  RESOURCE_IDS,
  SHARED_BUILDING_TYPES,
  levelBuildTime,
  levelCost,
  type BuildingType,
  type ProposalAction,
} from "@hradby/rules";
import { useState } from "react";
import type { BuildingView, HouseBuildingView, HouseView, PlotView } from "@hradby/shared";
import { useAtom, useAtomValue } from "jotai";
import { formatAmount, formatDuration } from "../format.ts";
import { t } from "../i18n/index.ts";
import { actionErrorAtom, cityAtom, myPlotsAtom, selectedPlotIdAtom } from "../state.ts";
import { useActions } from "../useGame.ts";
import { Button } from "./ui.tsx";
import { useServerNow } from "../useNow.ts";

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

function BuildingDetail({ building, house }: { building: HouseBuildingView; house: HouseView }) {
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
  building: HouseBuildingView | null;
  house: HouseView;
  now: number;
}) {
  const [selectedId, setSelectedId] = useAtom(selectedPlotIdAtom);
  const selected = selectedId === plot.id;
  const remaining = building?.completesAt != null ? building.completesAt - now : 0;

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

/** A plot that belongs to no house: the council can grant it or build a shared building on it. */
function CityPlot({
  plotId,
  kind,
  building,
  house,
}: {
  plotId: string;
  kind: PlotView["kind"];
  building: BuildingView | null;
  house: HouseView;
}) {
  const { propose, pending } = useActions();
  const [sent, setSent] = useState(false);
  if (building) {
    return (
      <div className="rounded-md border border-shared/40 p-3">
        <p className="font-medium text-shared">{t(`building.${building.type}`)}</p>
        <p className="text-sm text-text-muted">
          {t("plot.shared")} ·{" "}
          {building.status === "active" ? t("panel.level", { level: building.level }) : t(`status.${building.status}`)}
        </p>
      </div>
    );
  }
  const run = async (action: ProposalAction) => {
    if (await propose(action)) setSent(true);
  };
  return (
    <div className="flex flex-col gap-2 rounded-md border border-shared/40 p-3">
      <p className="font-medium text-shared">{t("plot.free")}</p>
      <p className="text-sm text-text-muted">{t("plot.freeText")}</p>
      {sent ? (
        <p role="status" className="text-sm">
          {t("council.proposed")}
        </p>
      ) : (
        <>
          <Button variant="shared" disabled={pending} onClick={() => void run({ type: "grant_plot", plotId, houseId: house.id })}>
            {t("plot.proposeGrant")}
          </Button>
          {kind === "city" &&
            SHARED_BUILDING_TYPES.map((type) => (
              <Button
                key={type}
                variant="secondary"
                disabled={pending}
                onClick={() => void run({ type: "build_shared", buildingType: type, plotId })}
              >
                {t("plot.proposeShared", { building: t(`building.${type}`) })}
              </Button>
            ))}
        </>
      )}
    </div>
  );
}

export function DistrictPanel({ house }: { house: HouseView }) {
  const plots = useAtomValue(myPlotsAtom);
  const city = useAtomValue(cityAtom);
  const selectedId = useAtomValue(selectedPlotIdAtom);
  const [error, setError] = useAtom(actionErrorAtom);
  const now = useServerNow();

  const selected = selectedId === null ? undefined : city?.plots.find((p) => p.id === selectedId);
  const selectedForeign = selected && selected.ownerHouseId !== null && selected.ownerHouseId !== house.id;
  const selectedBuilding = selected && city?.buildings.find((b) => b.plotId === selected.id);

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
      {selected && selected.ownerHouseId === null && (
        <CityPlot plotId={selected.id} kind={selected.kind} building={selectedBuilding ?? null} house={house} />
      )}
      <h3 className="text-sm font-semibold">{t("panel.plots")}</h3>
      {/* On wide screens the list scrolls on its own so the council below stays in view. */}
      <ul className="flex flex-col gap-2 lg:max-h-[38vh] lg:overflow-y-auto lg:pr-1">
        {plots.map(({ plot, building }) => (
          <PlotRow key={plot.id} plot={plot} building={building} house={house} now={now} />
        ))}
      </ul>
    </section>
  );
}
