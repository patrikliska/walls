import { BALANCE, RESOURCE_IDS } from "@hradby/rules";
import type { CityView, HouseView } from "@hradby/shared";
import { useAtomValue } from "jotai";
import { formatAmount, formatRate } from "../format.ts";
import { t } from "../i18n/index.ts";
import { treasuryAtom } from "../state.ts";
import { project, useServerNow } from "../useNow.ts";
import { SeasonCard } from "./RegionPanel.tsx";
import { Card } from "./ui.tsx";
import { armsOf } from "../heraldry.ts";
import { ArmsShield } from "./Arms.tsx";

export function TreasuryCard() {
  const treasury = useAtomValue(treasuryAtom);
  const now = useServerNow();
  if (!treasury) return null;
  const amounts = project(treasury.resources, treasury.rates, treasury.asOf, now);
  const shown = RESOURCE_IDS.filter((r) => amounts[r] >= 1 || treasury.rates[r] > 0);

  return (
    <Card className="border-shared/40">
      <h2 className="text-lg font-semibold text-shared">{t("treasury.title")}</h2>
      <p className="text-sm text-text-muted">{t("treasury.tax", { percent: Math.round(treasury.taxRate * 100) })}</p>
      <p className="text-xs text-text-muted">
        {t("treasury.upkeep", { percent: Math.round(BALANCE.treasury.upkeepShare * 100) })}
      </p>
      {shown.length > 0 ? (
        <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm tabular-nums">
          {shown.map((r) => (
            <li key={r}>
              <span className="text-text-muted">{t(`resource.${r}`)}</span> {formatAmount(amounts[r])}{" "}
              <span className="text-text-muted">{t("strip.perHour", { rate: formatRate(treasury.rates[r]) })}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-text-muted">{t("treasury.empty")}</p>
      )}
    </Card>
  );
}

export function CampCard({ city }: { city: CityView }) {
  if (!city.camp) return null;
  return (
    <Card className="border-own/40">
      <h2 className="text-lg font-semibold">{t("camp.title")}</h2>
      <p className="text-sm">{city.camp.from ? t("camp.from", { city: city.camp.from.name }) : t("camp.fromNone")}</p>
    </Card>
  );
}

export function CityPanel({ city, house }: { city: CityView; house: HouseView }) {
  return (
    <>
      <CampCard city={city} />
      <SeasonCard />
      <TreasuryCard />
      <Card>
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">{t("city.houses")}</h2>
          <span className="text-sm text-text-muted">
            {t("city.housesCount", { count: city.houses.length, max: BALANCE.city.maxHouses })}
          </span>
        </div>
        <ul className="flex flex-col gap-1">
          {city.houses.map((h) => (
            <li key={h.id} className="flex justify-between gap-2 text-sm">
              <span className={`flex items-center gap-1.5 ${h.id === house.id ? "font-semibold text-own" : ""}`}>
                <ArmsShield arms={armsOf(h.id, h.id === house.id ? "own" : "other")} />
                {h.name}
                {h.id === house.id && ` (${t("city.you")})`}
              </span>
              <span className="text-text-muted">{t(`district.${h.district}`)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
