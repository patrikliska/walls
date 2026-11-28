import type { ResourceId } from "@hradby/rules";
import type { HouseView } from "@hradby/shared";
import { formatAmount, formatRate } from "../format.ts";
import { t } from "../i18n/index.ts";
import { useHouseAmounts } from "./amounts.ts";

/** The production chains, raw material first. */
const CHAINS: ResourceId[][] = [
  ["grain", "flour", "bread"],
  ["ore", "iron", "weapons"],
  ["wood"],
  ["stone"],
];

function ResourceChip({ id, house, amount }: { id: ResourceId; house: HouseView; amount: number }) {
  const rate = house.rates[id];
  const rateClass = rate < 0 ? "text-danger" : rate > 0 ? "text-text" : "text-text-muted";
  return (
    <div className="flex min-h-control flex-col justify-center rounded-md border border-border bg-card px-3 py-1">
      <span className="text-xs text-text-muted">{t(`resource.${id}`)}</span>
      <span className="tabular-nums">
        <span className="font-medium">{formatAmount(amount)}</span>{" "}
        <span className={`text-sm ${rateClass}`}>{t("strip.perHour", { rate: formatRate(rate) })}</span>
      </span>
    </div>
  );
}

export function ProductionStrip({ house }: { house: HouseView }) {
  const amounts = useHouseAmounts(house);
  return (
    <footer className="flex flex-col gap-2 border-t border-border bg-bg px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{t("strip.title")}</h2>
        <span className="text-sm text-text-muted">{t("strip.capacity", { capacity: formatAmount(house.capacity) })}</span>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {CHAINS.map((chain) => (
          <ol key={chain.join("-")} className="flex items-center gap-1">
            {chain.map((id, index) => (
              <li key={id} className="flex items-center gap-1">
                {index > 0 && (
                  <span aria-hidden className="text-text-muted">
                    →
                  </span>
                )}
                <ResourceChip id={id} house={house} amount={amounts[id]} />
              </li>
            ))}
          </ol>
        ))}
      </div>
      {house.fed < 1 && (
        <p role="status" className="text-sm font-medium text-danger">
          {t("strip.hunger")}
        </p>
      )}
    </footer>
  );
}
