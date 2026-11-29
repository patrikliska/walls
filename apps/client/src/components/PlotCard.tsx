import {
  BALANCE,
  BUILDING_TYPES,
  RESOURCE_IDS,
  SHARED_BUILDING_TYPES,
  levelBuildTime,
  levelCost,
  type BuildingType,
  type ProposalAction,
  type SharedBuildingType,
} from "@hradby/rules";
import type { BuildingView, HouseBuildingView, HouseView, PlotView } from "@hradby/shared";
import { useAtom, useAtomValue } from "jotai";
import { useState, type ReactNode } from "react";
import { formatAmount, formatDuration } from "../format.ts";
import { t } from "../i18n/index.ts";
import { cityAtom, selectedPlotIdAtom } from "../state.ts";
import { useActions } from "../useGame.ts";
import { useServerNow } from "../useNow.ts";
import { Icon, ResourceIcon } from "./icons.tsx";
import { Button } from "./ui.tsx";

/** The map's picture of a building (M10): the same sprite as on the map, with own red or the city's blue roof. */
export function buildingImage(type: BuildingType | SharedBuildingType, level: number, roof: "own" | "shared" | "brown"): string {
  const shown = Math.min(BALANCE.levels.max, Math.max(1, level));
  return `${import.meta.env.BASE_URL}assets/buildings/${type}-${shown}-${roof}.webp`;
}

/** A building's picture; hides itself where the art is missing. */
export function BuildingPicture({ src, className = "" }: { src: string; className?: string }) {
  return (
    <img
      src={src}
      alt=""
      className={`object-contain ${className}`}
      onError={(e) => {
        e.currentTarget.style.visibility = "hidden";
      }}
    />
  );
}

/** Level pips: one filled per level. */
export function LevelPips({ level }: { level: number }) {
  return (
    <span className="flex gap-[3px]" aria-hidden="true">
      {Array.from({ length: BALANCE.levels.max }, (_, i) => (
        <i key={i} className={`h-[7px] w-[7px] rounded-full ${i < level ? "bg-own" : "bg-[#d8c7a3]"}`} />
      ))}
    </span>
  );
}

/** What a level costs, as resource chips; what the house lacks in red. */
function CostChips({ type, level, house }: { type: BuildingType; level: number; house: HouseView }) {
  const cost = levelCost(type, level);
  return (
    <ul className="flex flex-wrap gap-1.5">
      {RESOURCE_IDS.filter((r) => cost[r] > 0).map((r) => {
        const missing = house.resources[r] < cost[r];
        return (
          <li
            key={r}
            className={`flex items-center gap-1 rounded-full py-0.5 pr-2 pl-0.5 text-sm font-semibold tabular-nums ${missing ? "bg-danger/15 text-danger" : "bg-wood/12"}`}
          >
            <ResourceIcon id={r} size={20} />
            <span className="sr-only">{t(`resource.${r}`)} </span>
            {formatAmount(cost[r])}
          </li>
        );
      })}
      <li className="flex items-center gap-1 rounded-full bg-wood/12 py-0.5 pr-2 pl-0.5 text-sm font-semibold">
        <Icon name="clock" size={20} />
        {t("panel.duration", { time: formatDuration(levelBuildTime(type, level)) })}
      </li>
    </ul>
  );
}

function Header({ picture, title, children }: { picture: string | null; title: string; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      {picture && <BuildingPicture src={picture} className="h-14 w-16 shrink-0" />}
      <div className="grid gap-0.5">
        <h3 className="font-display text-lg leading-tight font-extrabold">{title}</h3>
        {children}
      </div>
    </div>
  );
}

function BuildingDetail({ building, house, now }: { building: HouseBuildingView; house: HouseView; now: number }) {
  const { upgrade, pending } = useActions();
  const flow = house.flows.find((f) => f.buildingId === building.id);
  const nextLevel = building.level + 1;
  const canUpgrade = building.status === "active" && building.level < BALANCE.levels.max;
  const def = BALANCE.buildings[building.type];
  const remaining = building.completesAt != null ? building.completesAt - now : 0;
  return (
    <>
      <Header picture={buildingImage(building.type, building.level || 1, "own")} title={t(`building.${building.type}`)}>
        <span className="text-sm text-text-muted">
          {building.status === "active"
            ? t("panel.level", { level: building.level })
            : `${t(`status.${building.status}`)} · ${t("panel.remaining", { time: formatDuration(remaining) })}`}
        </span>
        <LevelPips level={building.level} />
      </Header>
      {flow && def.workers > 0 && (
        <p className="text-sm text-text-muted">
          {t("panel.staffing", { percent: Math.round(flow.staffing * 100) })} ·{" "}
          {t("panel.efficiency", { percent: Math.round(flow.efficiency * 100) })}
        </p>
      )}
      {canUpgrade ? (
        <>
          <CostChips type={building.type} level={nextLevel} house={house} />
          <Button disabled={pending} onClick={() => void upgrade(building.id)}>
            <Icon name="hammer" size={20} />
            {t("panel.upgrade", { level: nextLevel })}
          </Button>
        </>
      ) : (
        building.level >= BALANCE.levels.max && <p className="text-sm text-text-muted">{t("panel.maxLevel")}</p>
      )}
    </>
  );
}

function BuildOptions({ plot, house }: { plot: PlotView; house: HouseView }) {
  const { build, pending } = useActions();
  const options = BUILDING_TYPES.filter((type) => BALANCE.buildings[type].plotKind === plot.kind);
  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-display text-lg font-extrabold">{t("panel.buildTitle")}</h3>
      <ul className="flex flex-col gap-2">
        {options.map((type) => (
          <li key={type} className="flex flex-col gap-2 rounded-lg border-[1.5px] border-border bg-paper p-2">
            <div className="flex items-center gap-2">
              <BuildingPicture src={buildingImage(type, 1, "own")} className="h-11 w-12 shrink-0" />
              <p className="flex-1 font-semibold">{t(`building.${type}`)}</p>
              <Button
                className="px-3"
                disabled={pending}
                onClick={() => void build(plot.id, type)}
                aria-label={`${t("panel.build")}: ${t(`building.${type}`)}`}
              >
                {t("panel.build")}
              </Button>
            </div>
            <CostChips type={type} level={1} house={house} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A plot that belongs to no house: the council can grant it or build a shared building on it. */
function CityPlot({ plotId, kind, building, house }: { plotId: string; kind: PlotView["kind"]; building: BuildingView | null; house: HouseView }) {
  const { propose, pending } = useActions();
  const [sent, setSent] = useState(false);
  if (building) {
    return (
      <Header picture={buildingImage(building.type, building.level || 1, "shared")} title={t(`building.${building.type}`)}>
        <span className="text-sm text-shared">
          {t("plot.shared")} ·{" "}
          {building.status === "active" ? t("panel.level", { level: building.level }) : t(`status.${building.status}`)}
        </span>
      </Header>
    );
  }
  const run = async (action: ProposalAction) => {
    if (await propose(action)) setSent(true);
  };
  return (
    <>
      <Header picture={null} title={t("plot.free")}>
        <span className="text-sm text-text-muted">{t("plot.freeText")}</span>
      </Header>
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
              <Button key={type} variant="secondary" disabled={pending} onClick={() => void run({ type: "build_shared", buildingType: type, plotId })}>
                {t("plot.proposeShared", { building: t(`building.${type}`) })}
              </Button>
            ))}
        </>
      )}
    </>
  );
}

/**
 * The card of the selected plot (M10): what stands on it and the one thing to do there (upgrade, build, or ask
 * the council), shown over the map next to the plot, or in the sheet on a phone.
 */
export function PlotCard({ house, className = "" }: { house: HouseView; className?: string }) {
  const city = useAtomValue(cityAtom);
  const [selectedId, setSelectedId] = useAtom(selectedPlotIdAtom);
  const now = useServerNow();
  const plot = selectedId === null ? undefined : city?.plots.find((p) => p.id === selectedId);
  if (!city || !plot) return null;
  const mine = plot.ownerHouseId === house.id;
  const foreign = (plot.ownerHouseId !== null && !mine) || !!plot.npcHouseId;
  const own = mine ? (house.buildings.find((b) => b.plotId === plot.id) ?? null) : null;
  const any = city.buildings.find((b) => b.plotId === plot.id) ?? null;
  return (
    <section className={`relative flex flex-col gap-3 ${className}`} aria-label={t("panel.plots")}>
      <button
        type="button"
        className="absolute -top-1 -right-1 grid h-11 w-11 place-items-center rounded-full text-text-muted hover:text-text"
        aria-label={t("sheet.close")}
        onClick={() => setSelectedId(null)}
      >
        <Icon name="close" size={20} />
      </button>
      {mine && own && <BuildingDetail building={own} house={house} now={now} />}
      {mine && !own && <BuildOptions plot={plot} house={house} />}
      {foreign && (
        <>
          {any && (
            <Header picture={buildingImage(any.type, any.level || 1, "brown")} title={t(`building.${any.type}`)}>
              <span className="text-sm text-text-muted">{t("panel.level", { level: any.level })}</span>
            </Header>
          )}
          <p className="pr-10 text-sm text-text-muted">{t("plot.notOwned")}</p>
        </>
      )}
      {!mine && !foreign && <CityPlot plotId={plot.id} kind={plot.kind} building={any} house={house} />}
    </section>
  );
}
