import { RESOURCE_IDS } from "@hradby/rules";
import type { CityView, HouseView } from "@hradby/shared";
import { useAtomValue, useSetAtom } from "jotai";
import { useState } from "react";
import { formatAmount, formatRate } from "../format.ts";
import { armsOf } from "../heraldry.ts";
import { t } from "../i18n/index.ts";
import { councilAtom, panelTabAtom, sheetOpenAtom } from "../state.ts";
import { ArmsShield } from "./Arms.tsx";
import { useHouseAmounts } from "./amounts.ts";
import { Icon, ResourceIcon } from "./icons.tsx";

/** Open council votes the house has not voted in yet. */
export function useUnvoted(): number {
  const council = useAtomValue(councilAtom);
  return council?.open.filter((p) => p.myVote === null).length ?? 0;
}

/** A small gold count on the corner of an icon. */
export function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span aria-hidden="true" className="absolute -top-1.5 -right-1.5 grid h-5 min-w-5 place-items-center rounded-full border-2 border-wood-dark bg-gold px-1 text-xs font-bold text-text">
      {count}
    </span>
  );
}

/**
 * The bar of dark wood over the map (M10): the house's arms, city and name, its resources as icons with amounts
 * and hourly change (what runs out in red), the city's state, the council's seal with the votes waiting for the
 * house, and a menu.
 */
export function TopBar({ city, house, onLogout }: { city: CityView; house: HouseView; onLogout: () => void }) {
  const siege = city.state === "siege";
  const amounts = useHouseAmounts(house);
  const unvoted = useUnvoted();
  const setTab = useSetAtom(panelTabAtom);
  const setSheet = useSetAtom(sheetOpenAtom);
  const [menu, setMenu] = useState(false);
  return (
    <header className="wood relative z-20 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b-[3px] border-[#241910] px-3 py-1.5">
      <div className="flex items-center gap-2">
        <ArmsShield arms={armsOf(house.id, "own")} size={24} />
        <h1 className="hidden font-display text-xl font-extrabold text-gold-light [text-shadow:0_1px_0_#000] sm:block">
          {t("app.title")}
        </h1>
      </div>
      <div className="grid min-w-0 leading-tight">
        <span className="truncate text-sm font-semibold">{city.name}</span>
        <span className="truncate text-xs text-on-wood-muted">{house.name}</span>
      </div>
      <div className="ml-auto flex items-center gap-2 lg:order-last">
        {city.overlord && (
          <span className="hidden rounded-md bg-black/25 px-2 py-1 text-xs sm:inline">{t("top.vassal", { city: city.overlord.name })}</span>
        )}
        <span
          className={`flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-white shadow-[inset_0_-2px_0_rgb(0_0_0/0.25)] ${siege ? "bg-danger" : "bg-peace"}`}
        >
          <Icon name={siege ? "fire" : "dove"} size={18} />
          {t(`city.state.${city.state}`)}
        </span>
        <button
          type="button"
          className="relative grid h-11 w-11 place-items-center rounded-[10px] bg-gradient-to-b from-[#3d6290] to-shared text-gold-light shadow-[0_2px_0_#241910]"
          aria-label={t("tab.council")}
          onClick={() => {
            setTab("council");
            setSheet(true);
          }}
        >
          <Icon name="council" size={26} />
          <Badge count={unvoted} />
        </button>
        <div className="relative">
          <button
            type="button"
            className="wood-button grid h-11 w-11 place-items-center rounded-[10px]"
            aria-label={t("top.menu")}
            aria-expanded={menu}
            onClick={() => setMenu((open) => !open)}
          >
            <Icon name="more" size={26} />
          </button>
          {menu && (
            <div className="parchment absolute top-12 right-0 z-30 flex min-w-40 flex-col rounded-lg p-1">
              <button type="button" className="min-h-control rounded-md px-3 text-left font-medium hover:bg-paper" onClick={onLogout}>
                {t("auth.logout")}
              </button>
            </div>
          )}
        </div>
      </div>
      <ul
        className="flex w-full gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] lg:w-auto lg:flex-1 lg:pb-0"
        aria-label={house.name}
      >
        {RESOURCE_IDS.map((r) => {
          const rate = house.rates[r];
          const low = rate < 0;
          return (
            <li
              key={r}
              title={t(`resource.${r}`)}
              className={`flex h-10 shrink-0 items-center gap-1 rounded-full bg-black/30 py-0 pr-2.5 pl-1 shadow-[inset_0_1px_2px_rgb(0_0_0/0.4)] ${low ? "ring-2 ring-[#e0634a] ring-inset" : ""}`}
            >
              <ResourceIcon id={r} size={26} />
              <span className="grid leading-none">
                <span className="sr-only">{t(`resource.${r}`)} </span>
                <span className="text-sm font-semibold text-[#fff6e0] tabular-nums">{formatAmount(amounts[r])}</span>
                <span className={`text-[11px] tabular-nums ${low ? "text-[#ff9c86]" : rate > 0 ? "text-[#a9d07a]" : "text-on-wood-muted"}`}>
                  {t("strip.perHour", { rate: formatRate(rate) })}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </header>
  );
}
