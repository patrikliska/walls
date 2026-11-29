import type { ResourceId } from "@hradby/rules";
import type { HouseView } from "@hradby/shared";
import { Fragment } from "react";
import { formatAmount, formatRate } from "../format.ts";
import { t } from "../i18n/index.ts";
import { ResourceIcon } from "./icons.tsx";

/** The production chains, raw material first. */
const CHAINS: ResourceId[][] = [
  ["grain", "flour", "bread"],
  ["ore", "iron", "weapons"],
  ["wood"],
  ["stone"],
];

/**
 * The house's production chains (M10): each resource as its icon with the hourly change, arrows along a chain,
 * what runs out in red and a warning when the people go hungry. A wooden strip over the map on wide screens,
 * a row in the district sheet on a phone. Amounts are in the top bar.
 */
export function ProductionStrip({ house, variant = "map" }: { house: HouseView; variant?: "map" | "sheet" }) {
  const onWood = variant === "map";
  return (
    <footer
      className={
        onWood
          ? "wood flex flex-wrap items-center gap-x-1 gap-y-1 rounded-[14px] px-2.5 py-1.5"
          : "flex shrink-0 items-center gap-x-1 overflow-x-auto rounded-lg border-[1.5px] border-border bg-paper/70 px-2 py-1 [scrollbar-width:none] [&>*]:shrink-0"
      }
    >
      <h2 className={`mr-1.5 font-display text-[15px] font-extrabold ${onWood ? "text-gold-light" : ""}`}>{t("strip.title")}</h2>
      {CHAINS.map((chain, c) => (
        <ol key={chain.join("-")} className={`flex items-center gap-0.5 ${c > 0 ? "ml-2" : ""}`}>
          {chain.map((id, index) => {
            const rate = house.rates[id];
            return (
              <Fragment key={id}>
                {index > 0 && (
                  <li aria-hidden="true" className={`font-bold ${onWood ? "text-[#b59a6e]" : "text-text-muted"}`}>
                    ›
                  </li>
                )}
                <li
                  title={t(`resource.${id}`)}
                  className={`flex h-9 items-center gap-1 rounded-full py-0 pr-2 pl-0.5 ${onWood ? "bg-black/30" : "bg-wood/10"} ${rate < 0 ? "ring-2 ring-[#e0634a] ring-inset" : ""}`}
                >
                  <ResourceIcon id={id} size={24} />
                  <span className="sr-only">{t(`resource.${id}`)} </span>
                  <span
                    className={`text-sm font-semibold tabular-nums ${rate < 0 ? (onWood ? "text-[#ff9c86]" : "text-danger") : onWood ? "text-[#fff6e0]" : ""}`}
                  >
                    {t("strip.perHour", { rate: formatRate(rate) })}
                  </span>
                </li>
              </Fragment>
            );
          })}
        </ol>
      ))}
      <span className={`ml-2 text-xs ${onWood ? "text-on-wood-muted" : "text-text-muted"}`}>
        {t("strip.capacity", { capacity: formatAmount(house.capacity) })}
      </span>
      {house.fed < 1 && (
        <p role="status" className="ml-2 flex h-8 items-center gap-1.5 rounded-full bg-danger px-3 text-[13px] font-bold text-white">
          <ResourceIcon id="bread" size={18} />
          {t("strip.hunger")}
        </p>
      )}
    </footer>
  );
}
