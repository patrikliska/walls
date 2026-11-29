import { BALANCE } from "@hradby/rules";
import type { InfluenceView, NpcView, ShareOfferView } from "@hradby/shared";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { formatAmount, formatRate } from "../format.ts";
import { t } from "../i18n/index.ts";
import { houseAtom, influenceAtom } from "../state.ts";
import { useActions } from "../useGame.ts";
import { Button, Card, Field } from "./ui.tsx";
import { armsOf } from "../heraldry.ts";
import { ArmsShield } from "./Arms.tsx";

const percent = (share: number) => `${(share * 100).toLocaleString("cs", { maximumFractionDigits: 1 })} %`;

/** A bar of a share of the city, 0..1. */
function ShareBar({ share, tone }: { share: number; tone: "own" | "shared" | "muted" }) {
  const color = tone === "own" ? "bg-own" : tone === "shared" ? "bg-shared" : "bg-text-muted/50";
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-bg" aria-hidden>
      <div className={`h-full ${color}`} style={{ width: `${Math.min(100, share * 100)}%` }} />
    </div>
  );
}

function Standing({ view, houseId }: { view: InfluenceView; houseId: string }) {
  const npcShare = view.total > 0 ? (view.total - view.voting) / view.total : 0;
  return (
    <Card>
      <h2 className="text-lg font-semibold">{t("influence.title")}</h2>
      <p className="text-sm text-text-muted">
        {t("influence.mine", { influence: formatAmount(view.me.influence), share: percent(view.me.share) })}
      </p>
      <ul className="flex flex-col gap-2">
        {view.houses.map((h) => (
          <li key={h.id} className="flex flex-col gap-1">
            <div className="flex justify-between gap-2 text-sm">
              <span className={`flex items-center gap-1.5 ${h.id === houseId ? "font-semibold text-own" : ""}`}>
                <ArmsShield arms={armsOf(h.id, h.id === houseId ? "own" : "other")} />
                {h.name}
                {view.lord?.id === h.id && ` · ${t("influence.lordMark")}`}
              </span>
              <span className="tabular-nums text-text-muted">{percent(h.share)}</span>
            </div>
            <ShareBar share={h.share} tone={h.id === houseId ? "own" : "muted"} />
          </li>
        ))}
        <li className="flex flex-col gap-1">
          <div className="flex justify-between gap-2 text-sm text-text-muted">
            <span>{t("influence.npcsTotal")}</span>
            <span className="tabular-nums">{percent(npcShare)}</span>
          </div>
          <ShareBar share={npcShare} tone="shared" />
        </li>
      </ul>
    </Card>
  );
}

function Lord({ view, houseId }: { view: InfluenceView; houseId: string }) {
  const { declareLord, propose, pending } = useActions();
  const lord = view.lord;
  return (
    <Card className="border-shared/40">
      <h2 className="text-lg font-semibold text-shared">{t("lord.title")}</h2>
      {lord ? (
        <>
          <p className="text-sm">{t("lord.rules", { house: lord.name })}</p>
          <p className="text-xs text-text-muted">{t("lord.bar", { share: percent(lord.conspiracyBar) })}</p>
          {lord.id !== houseId && (
            <Button variant="shared" disabled={pending} onClick={() => void propose({ type: "depose_lord" })}>
              {t("lord.depose")}
            </Button>
          )}
        </>
      ) : (
        <>
          <p className="text-sm text-text-muted">
            {t("lord.none", { share: percent(BALANCE.lord.threshold) })}
          </p>
          <Button variant="shared" disabled={pending || view.me.declare !== null} onClick={() => void declareLord()}>
            {t("lord.declare")}
          </Button>
          {view.me.declare && <p className="text-xs text-text-muted">{t(`error.${view.me.declare}`)}</p>}
        </>
      )}
    </Card>
  );
}

function NpcCard({ npc, fee }: { npc: NpcView; fee: number | null }) {
  const { buyShares, sellShares, offerShares, pending } = useActions();
  const silver = useAtomValue(houseAtom)?.resources.silver ?? 0;
  const [count, setCount] = useState("1");
  const [price, setPrice] = useState(String(Math.max(1, npc.buyPrice)));
  const n = Number(count);
  const valid = Number.isInteger(n) && n > 0;
  const takeover = BALANCE.shares.takeover;
  return (
    <li className="flex flex-col gap-2 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">{npc.name}</span>
        <span className="text-xs text-text-muted">{t(`district.${npc.district}`)}</span>
      </div>
      <p className="text-sm text-text-muted">
        {t("npc.value", { value: formatAmount(npc.value) })} ·{" "}
        {t("npc.held", { held: npc.held, total: BALANCE.shares.perHouse, mine: npc.mine })}
      </p>
      <ShareBar share={npc.mine / takeover} tone="own" />
      <p className="text-xs text-text-muted">
        {t("npc.takeover", { needed: Math.max(0, takeover - npc.mine) })} ·{" "}
        {t("npc.dividend", { silver: formatRate(npc.dividendPerShare) })}
      </p>
      {fee !== null && (
        <>
          <p className="text-sm tabular-nums">
            {t("npc.prices", { buy: formatAmount(npc.buyPrice), sell: formatAmount(npc.sellPrice) })}
          </p>
          <div className="grid grid-cols-[1fr_auto_auto] items-end gap-2">
            <Field
              label={t("npc.count")}
              name="count"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={count}
              onChange={(e) => setCount(e.target.value)}
              hint={t("npc.today", { count: npc.canBuyToday })}
            />
            <Button
              disabled={pending || !valid || n > npc.canBuyToday || npc.buyPrice * n > silver}
              onClick={() => void buyShares({ npcHouseId: npc.id, count: n })}
            >
              {t("npc.buy")}
            </Button>
            <Button
              variant="secondary"
              disabled={pending || !valid || n > npc.mine}
              onClick={() => void sellShares({ npcHouseId: npc.id, count: n })}
            >
              {t("npc.sell")}
            </Button>
          </div>
          {npc.mine > 0 && (
            <div className="grid grid-cols-[1fr_auto] items-end gap-2">
              <Field
                label={t("npc.offerPrice")}
                name="price"
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
              <Button
                variant="secondary"
                disabled={pending || !valid || n > npc.mine || !(Number(price) >= 1)}
                onClick={() => void offerShares({ npcHouseId: npc.id, count: n, price: Number(price) })}
              >
                {t("npc.offer")}
              </Button>
            </div>
          )}
        </>
      )}
    </li>
  );
}

function Offer({ offer, npcName, houseId }: { offer: ShareOfferView; npcName: string; houseId: string }) {
  const { acceptOffer, withdrawOffer, pending } = useActions();
  const mine = offer.seller.id === houseId;
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span>
        {t("offer.line", { npc: npcName, seller: offer.seller.name, count: offer.count, price: formatAmount(offer.price) })}
      </span>
      {mine ? (
        <Button variant="secondary" disabled={pending} onClick={() => void withdrawOffer(offer.id)}>
          {t("offer.withdraw")}
        </Button>
      ) : (
        <Button disabled={pending} onClick={() => void acceptOffer(offer.id, 1)}>
          {t("offer.buyOne", { price: formatAmount(offer.price) })}
        </Button>
      )}
    </li>
  );
}

/** The panel tab of influence: who weighs what in the city, the lord, and the NPC houses' shares (M7). */
export function InfluencePanel() {
  const view = useAtomValue(influenceAtom);
  const house = useAtomValue(houseAtom);
  if (!view || !house) return null;
  const npcName = (id: string) => view.npcs.find((n) => n.id === id)?.name ?? "";
  return (
    <div className="flex flex-col gap-4">
      <Standing view={view} houseId={house.id} />
      <Lord view={view} houseId={house.id} />
      <Card>
        <h2 className="text-lg font-semibold">{t("npc.title")}</h2>
        <p className="text-sm text-text-muted">
          {view.fee === null
            ? t("npc.noMarket")
            : t("npc.intro", { fee: percent(view.fee), takeover: BALANCE.shares.takeover })}
        </p>
        {view.npcs.length === 0 ? (
          <p className="text-sm text-text-muted">{t("npc.none")}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {view.npcs.map((npc) => (
              <NpcCard key={npc.id} npc={npc} fee={view.fee} />
            ))}
          </ul>
        )}
      </Card>
      {view.offers.length > 0 && (
        <Card>
          <h2 className="text-lg font-semibold">{t("offer.title")}</h2>
          <ul className="flex flex-col gap-2">
            {view.offers.map((o) => (
              <Offer key={o.id} offer={o} npcName={npcName(o.npcHouseId)} houseId={house.id} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
