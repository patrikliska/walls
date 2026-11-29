import { useAtom, useAtomValue } from "jotai";
import { useState } from "react";
import { formatAmount, formatLongDuration } from "../format.ts";
import { t } from "../i18n/index.ts";
import { regionAtom, seasonAtom, selectedCityIdAtom, warAtom } from "../state.ts";
import { useActions } from "../useGame.ts";
import { useServerNow } from "../useNow.ts";
import { Button, Card } from "./ui.tsx";
import { TargetCity } from "./WarPanel.tsx";

/** The city selected on the regional map: who it is and what the council can do about it. */
export function RegionCityCard() {
  const region = useAtomValue(regionAtom);
  const war = useAtomValue(warAtom);
  const [selectedId, setSelectedId] = useAtom(selectedCityIdAtom);
  const now = useServerNow();
  const { propose, pending } = useActions();
  const [sent, setSent] = useState<string | null>(null);
  const city = region?.cities.find((c) => c.id === selectedId);
  if (!region || !city) return null;

  const mine = city.id === region.myCityId;
  const alliance = region.alliances.find((a) => a.cityId === city.id);
  const overlord = region.cities.find((c) => c.id === city.overlordCityId);
  const target = war?.cities.find((c) => c.id === city.id);
  const allianceAction =
    !alliance || alliance.status === "offered_to_us"
      ? { type: "alliance" as const, label: alliance ? t("alliance.accept") : t("alliance.propose") }
      : alliance.status === "active"
        ? { type: "end_alliance" as const, label: t("alliance.end") }
        : null;

  return (
    <section
      aria-label={city.name}
      className="absolute top-2 left-2 flex max-h-[calc(100%-1rem)] w-[min(22rem,calc(100%-1rem))] flex-col gap-2 overflow-y-auto rounded-lg border-[1.5px] border-border bg-paper/70/95 p-3 shadow-md"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{city.name}</h2>
          <p className="text-sm text-text-muted">
            {mine ? t("region.mine") : t("region.houses", { count: city.houseCount })}
          </p>
        </div>
        <Button variant="secondary" className="px-3 text-sm" onClick={() => setSelectedId(null)}>
          {t("region.close")}
        </Button>
      </div>
      {city.camp && <p className="text-sm font-medium">{t("region.camp")}</p>}
      {overlord && <p className="text-sm text-danger">{t("region.vassalOf", { city: overlord.name })}</p>}
      {city.protectedUntil !== null && city.protectedUntil > now && (
        <p className="text-sm text-shared">{t("region.protected", { time: formatLongDuration(city.protectedUntil - now) })}</p>
      )}
      {alliance && <p className="text-sm font-medium text-shared">{t(`alliance.${alliance.status}`)}</p>}
      {!mine && war && target && (
        <ul>
          <TargetCity target={target} war={war} />
        </ul>
      )}
      {!mine &&
        allianceAction &&
        (sent === city.id ? (
          <p role="status" className="text-sm">
            {t("alliance.proposed")}
          </p>
        ) : (
          <Button
            variant="shared"
            disabled={pending}
            onClick={async () => {
              if (await propose({ type: allianceAction.type, cityId: city.id })) setSent(city.id);
            }}
          >
            {allianceAction.label}
          </Button>
        ))}
    </section>
  );
}

/** The season: when it ends and how the cities and the player's house stand. */
export function SeasonCard() {
  const season = useAtomValue(seasonAtom);
  const now = useServerNow();
  if (!season) return null;
  return (
    <Card>
      <h2 className="text-lg font-semibold">{t("season.title", { world: season.world.name })}</h2>
      <p className="text-sm text-text-muted">{t("season.endsIn", { time: formatLongDuration(season.world.endsAt - now) })}</p>
      <h3 className="text-sm font-semibold">{t("season.cities")}</h3>
      <ol className="flex flex-col gap-1 text-sm tabular-nums">
        {season.cities.map((c) => (
          <li key={c.id}>
            {t("season.cityLine", { rank: c.rank, city: c.name, vassals: c.vassals, score: formatAmount(c.score) })}
          </li>
        ))}
      </ol>
      {season.houses.length > 0 && (
        <>
          <h3 className="text-sm font-semibold">{t("season.houses")}</h3>
          <ol className="flex flex-col gap-1 text-sm tabular-nums">
            {season.houses.map((h) => (
              <li key={h.id}>
                {t("season.houseLine", {
                  rank: h.rank,
                  house: h.name,
                  produced: formatAmount(h.produced),
                  battle: h.battle,
                  score: formatAmount(h.score),
                })}
              </li>
            ))}
          </ol>
        </>
      )}
      {season.previous?.cities[0] && (
        <p className="text-sm text-text-muted">
          {t("season.previous", { world: season.previous.name, city: season.previous.cities[0].name })}
        </p>
      )}
    </Card>
  );
}
