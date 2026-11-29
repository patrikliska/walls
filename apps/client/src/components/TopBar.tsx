import { RESOURCE_IDS } from "@hradby/rules";
import type { CityView, HouseView } from "@hradby/shared";
import { formatAmount } from "../format.ts";
import { t } from "../i18n/index.ts";
import { useHouseAmounts } from "./amounts.ts";
import { armsOf } from "../heraldry.ts";
import { ArmsShield } from "./Arms.tsx";

export function TopBar({ city, house, onLogout }: { city: CityView; house: HouseView; onLogout: () => void }) {
  const siege = city.state === "siege";
  const amounts = useHouseAmounts(house);
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-text px-4 py-2 text-card">
      <h1 className="text-lg font-semibold">{t("app.title")}</h1>
      <span className="flex items-center gap-1.5 text-card/80">
        <ArmsShield arms={armsOf(house.id, "own")} size={16} />
        {city.name} · {house.name}
      </span>
      <ul className="flex flex-1 flex-wrap gap-x-3 gap-y-1 text-sm" aria-label={house.name}>
        {RESOURCE_IDS.map((r) => (
          <li key={r} className="whitespace-nowrap">
            <span className="text-card/70">{t(`resource.${r}`)}</span>{" "}
            <span className="font-medium tabular-nums">{formatAmount(amounts[r])}</span>
          </li>
        ))}
      </ul>
      {city.overlord && (
        <span className="rounded bg-card/15 px-2 py-1 text-sm text-card">{t("top.vassal", { city: city.overlord.name })}</span>
      )}
      <span className={`rounded px-2 py-1 text-sm font-medium ${siege ? "bg-danger text-card" : "bg-card/15 text-card"}`}>
        {t(`city.state.${city.state}`)}
      </span>
      <button type="button" className="min-h-control rounded-md px-3 text-sm text-card/80 hover:text-card" onClick={onLogout}>
        {t("auth.logout")}
      </button>
    </header>
  );
}
