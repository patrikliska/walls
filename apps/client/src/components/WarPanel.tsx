import { DEFENSE_POSTS, GATE_SIDES, recruitCost, type GateSide } from "@hradby/rules";
import type { CampaignView, HouseView, WarCityView, WarView } from "@hradby/shared";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { formatDuration } from "../format.ts";
import { t } from "../i18n/index.ts";
import { formatResources } from "../proposals.ts";
import { warAtom } from "../state.ts";
import { useActions } from "../useGame.ts";
import { useServerNow } from "../useNow.ts";
import { Button, Card, Field } from "./ui.tsx";

const select = "min-h-control rounded-md border-[1.5px] border-border bg-paper px-3";

/** Residents neither working for the retinue nor away; display only. */
function freeResidents(house: HouseView): number {
  return Math.max(0, house.residents - house.retinue - house.away);
}

function RetinueCard({ house }: { house: HouseView }) {
  const { changeRetinue, pending } = useActions();
  const [men, setMen] = useState("1");
  const n = Number(men);
  const valid = Number.isInteger(n) && n > 0;
  return (
    <Card>
      <h2 className="text-lg font-semibold">{t("war.retinue")}</h2>
      <p className="text-sm text-text-muted">
        {t("war.retinueText", { home: house.retinue, away: house.away, free: freeResidents(house) })}
      </p>
      <Field
        label={t("war.men")}
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        value={men}
        onChange={(e) => setMen(e.target.value)}
        hint={t("war.recruitCost", { cost: formatResources(recruitCost(1)) })}
      />
      <div className="grid grid-cols-2 gap-2">
        <Button disabled={pending || !valid} onClick={() => void changeRetinue({ action: "recruit", men: n })}>
          {t("war.recruit")}
        </Button>
        <Button variant="secondary" disabled={pending || !valid} onClick={() => void changeRetinue({ action: "dismiss", men: n })}>
          {t("war.dismiss")}
        </Button>
      </div>
      <DefensePicker house={house} />
    </Card>
  );
}

/** Where the house's retinue stands during a siege, and whether it joins a sortie. */
export function DefensePicker({ house }: { house: HouseView }) {
  const { setDefense, pending } = useActions();
  const { post, sortie } = house.defense;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium">{t("war.post")}</p>
      <div className="grid grid-cols-3 gap-1" role="group" aria-label={t("war.post")}>
        {DEFENSE_POSTS.map((p) => (
          <Button
            key={p}
            className="px-2 text-sm"
            variant={post === p ? "primary" : "secondary"}
            aria-pressed={post === p}
            disabled={pending}
            onClick={() => void setDefense({ post: p, sortie })}
          >
            {t(`war.post.${p}`)}
          </Button>
        ))}
      </div>
      <Button
        variant={sortie ? "primary" : "secondary"}
        aria-pressed={sortie}
        disabled={pending}
        onClick={() => void setDefense({ post, sortie: !sortie })}
      >
        {t("war.sortie")}
      </Button>
      <p className="text-xs text-text-muted">{sortie ? t("war.sortieOn") : t("war.sortieHint")}</p>
    </div>
  );
}

/** One line saying where a campaign stands and how long until its next step. */
export function campaignStatus(c: CampaignView, now: number): string {
  const until = (at: number | null) => formatDuration((at ?? now) - now);
  switch (c.status) {
    case "mustering":
      return t("war.status.mustering", { time: until(c.departsAt) });
    case "marching":
      return t("war.status.marching", { time: until(c.arrivesAt) });
    case "besieging":
      return t("war.status.besieging", { time: until(c.assaultAt) });
    case "returning":
      return t("war.status.returning", { time: until(c.returnsAt) });
    default:
      return c.outcome ? t(`war.outcome.${c.outcome}`) : "";
  }
}

function OwnCampaign({ campaign, house, now }: { campaign: CampaignView; house: HouseView; now: number }) {
  const { contribute, pending } = useActions();
  const [men, setMen] = useState(String(campaign.myMen || house.retinue));
  const n = Number(men);
  return (
    <li className="flex flex-col gap-2 rounded-md border border-own/30 p-3">
      <p className="font-medium">
        {t("war.campaign", { city: campaign.target.name })} · {t(`gate.${campaign.gate}`)}
      </p>
      <p className="text-sm text-text-muted">{campaignStatus(campaign, now)}</p>
      <p className="text-sm">{t("war.campaignMen", { men: campaign.men, mine: campaign.myMen })}</p>
      {campaign.outcome && <p className="text-sm font-medium">{t(`war.outcome.${campaign.outcome}`)}</p>}
      {campaign.loot && formatResources(campaign.loot) && (
        <p className="text-sm text-text-muted">{t("war.loot", { loot: formatResources(campaign.loot) })}</p>
      )}
      {campaign.status === "mustering" && (
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (Number.isInteger(n) && n >= 0) void contribute(campaign.id, n);
          }}
        >
          <div className="flex-1">
            <Field label={t("war.pledge")} type="number" inputMode="numeric" min={0} max={house.retinue} step={1} value={men} onChange={(e) => setMen(e.target.value)} />
          </div>
          <Button type="submit" disabled={pending}>
            {t("war.pledgeSubmit")}
          </Button>
        </form>
      )}
    </li>
  );
}

export function TargetCity({ target, war }: { target: WarCityView; war: WarView }) {
  const { propose, pending } = useActions();
  const [gate, setGate] = useState<GateSide>("north");
  const [sent, setSent] = useState(false);
  const isVassal = target.overlordCityId === war.cityId;
  const isOverlord = war.overlord?.id === target.id;
  // Settlements of too few houses stay out of the war (M8): nobody attacks them and they lead no campaigns.
  const canAttack = !isVassal && !target.outOfWar && !war.outOfWar;
  return (
    <li className="flex flex-col gap-2 rounded-md border border-border p-3">
      <p className="font-medium">
        {target.name}
        {isVassal && <span className="text-text-muted"> · {t("war.myVassal")}</span>}
        {isOverlord && <span className="text-danger"> · {t("war.myOverlord")}</span>}
        {target.outOfWar && <span className="text-text-muted"> · {t("war.targetOutOfWar")}</span>}
      </p>
      <p className="text-sm text-text-muted">
        {t("war.distance", { distance: Math.round(target.distance), time: formatDuration(target.marchMs), count: target.houseCount })}
      </p>
      {sent ? (
        <p role="status" className="text-sm">
          {t("war.proposed")}
        </p>
      ) : (
        canAttack && (
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="sr-only">{t("war.gate")}</span>
              <select className={select} aria-label={t("war.gate")} value={gate} onChange={(e) => setGate(e.target.value as GateSide)}>
                {GATE_SIDES.map((g) => (
                  <option key={g} value={g}>
                    {t(`gate.${g}`)}
                  </option>
                ))}
              </select>
            </label>
            <Button
              variant="shared"
              disabled={pending}
              onClick={async () => {
                if (await propose({ type: "campaign", targetCityId: target.id, gate })) setSent(true);
              }}
            >
              {t(isOverlord ? "war.proposeRevolt" : "war.propose")}
            </Button>
          </div>
        )
      )}
    </li>
  );
}

function History({ war }: { war: WarView }) {
  const { replay, pending } = useActions();
  if (war.history.length === 0) return null;
  return (
    <Card>
      <h2 className="text-lg font-semibold">{t("war.history")}</h2>
      <ul className="flex flex-col gap-2">
        {war.history.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              {t("war.historyLine", { attacker: c.attacker.name, target: c.target.name })} ·{" "}
              <span className="font-medium">{c.outcome && t(`war.outcome.${c.outcome}`)}</span>
            </span>
            {c.hasLog && (
              <Button variant="secondary" disabled={pending} onClick={() => void replay(c.id)}>
                {t("war.replay")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function WarPanel({ house }: { house: HouseView }) {
  const war = useAtomValue(warAtom);
  const now = useServerNow();
  if (!war) return null;
  return (
    <>
      <RetinueCard house={house} />
      {war.grudges.length > 0 && (
        <Card className="border-danger/40">
          <h2 className="text-lg font-semibold text-danger">{t("war.grudge")}</h2>
          <ul className="text-sm">
            {war.grudges.map((g) => (
              <li key={g.city.id} className="font-medium">
                {t("war.grudgeLine", { city: g.city.name })}
              </li>
            ))}
          </ul>
          <p className="text-sm text-text-muted">{t("war.grudgeText", { percent: Math.round(war.grudgeBonus * 100) })}</p>
        </Card>
      )}
      {war.outOfWar && (
        <Card>
          <p className="text-sm text-text-muted">{t("war.outOfWar", { count: war.minHouses })}</p>
        </Card>
      )}
      {(war.overlord || war.vassals.length > 0) && (
        <Card className="border-shared/40">
          {war.overlord && (
            <>
              <p className="font-medium text-danger">{t("war.overlord", { city: war.overlord.name })}</p>
              <p className="text-sm text-text-muted">{t("war.overlordText", { time: formatDuration(war.overlord.nextTributeAt - now) })}</p>
            </>
          )}
          {war.vassals.length > 0 && (
            <>
              <h2 className="text-lg font-semibold text-shared">{t("war.vassals")}</h2>
              <ul className="text-sm">
                {war.vassals.map((v) => (
                  <li key={v.id}>{t("war.vassalLine", { city: v.name, time: formatDuration(v.nextTributeAt - now) })}</li>
                ))}
              </ul>
            </>
          )}
        </Card>
      )}
      {war.outgoing.length > 0 && (
        <Card className="border-own/40">
          <ul className="flex flex-col gap-2">
            {war.outgoing.map((c) => (
              <OwnCampaign key={c.id} campaign={c} house={house} now={now} />
            ))}
          </ul>
        </Card>
      )}
      <Card>
        <h2 className="text-lg font-semibold">{t("war.cities")}</h2>
        {war.cities.length === 0 ? (
          <p className="text-sm text-text-muted">{t("war.noCities")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {war.cities.map((c) => (
              <TargetCity key={c.id} target={c} war={war} />
            ))}
          </ul>
        )}
      </Card>
      <History war={war} />
    </>
  );
}
