import {
  BALANCE,
  GATE_SIDES,
  RESOURCE_IDS,
  type FortificationTarget,
  type ProposalAction,
  type ResourceId,
} from "@hradby/rules";
import type { CityView, HouseView, ProposalView } from "@hradby/shared";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { formatAmount, formatDuration } from "../format.ts";
import { t } from "../i18n/index.ts";
import { describeProposal, formatResources } from "../proposals.ts";
import { cityAtom, councilAtom, warAtom } from "../state.ts";
import { useActions } from "../useGame.ts";
import { useServerNow } from "../useNow.ts";
import { Button, Card, Field } from "./ui.tsx";

const select = "min-h-control rounded-md border-[1.5px] border-border bg-paper px-3";

function OpenProposal({ proposal, city, now }: { proposal: ProposalView; city: CityView; now: number }) {
  const { vote, pending } = useActions();
  const war = useAtomValue(warAtom);
  return (
    <li className="flex flex-col gap-2 rounded-md border border-shared/30 bg-bg/50 p-3">
      <p className="font-medium">{describeProposal(proposal.action, city, war)}</p>
      <p className="text-sm text-text-muted">
        {t("council.proposedBy", { house: proposal.proposer.name })} ·{" "}
        {t("council.closesIn", { time: formatDuration(proposal.closesAt - now) })}
      </p>
      {proposal.cost && formatResources(proposal.cost) && (
        <p className="text-sm text-text-muted">{t("council.cost", { cost: formatResources(proposal.cost) })}</p>
      )}
      <p className="text-sm tabular-nums">
        {t("council.votes", { yes: formatAmount(proposal.yes), no: formatAmount(proposal.no) })}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {(["yes", "no"] as const).map((choice) => (
          <Button
            key={choice}
            variant={proposal.myVote === choice ? "shared" : "secondary"}
            aria-pressed={proposal.myVote === choice}
            disabled={pending}
            onClick={() => void vote(proposal.id, choice)}
          >
            {t(`council.${choice}`)}
          </Button>
        ))}
      </div>
      {proposal.myVote && <p className="text-xs text-text-muted">{t(`council.myVote.${proposal.myVote}`)}</p>}
    </li>
  );
}

type FormType = "set_tax" | "upgrade_fortification" | "upgrade_shared" | "grant_resources" | "exile";
const FORM_TYPES: readonly FormType[] = ["set_tax", "upgrade_fortification", "upgrade_shared", "grant_resources", "exile"];

function ProposalForm({ city, house, onDone }: { city: CityView; house: HouseView; onDone: () => void }) {
  const { propose, pending } = useActions();
  const [type, setType] = useState<FormType>("set_tax");
  const [percent, setPercent] = useState(String(Math.round(house.taxRate * 100)));
  const [target, setTarget] = useState<FortificationTarget>("walls");
  const sharedBuildings = city.buildings.filter((b) => b.ownerHouseId === null && !b.npcHouseId && b.status === "active");
  const [buildingId, setBuildingId] = useState(sharedBuildings[0]?.id ?? "");
  const [houseId, setHouseId] = useState(house.id);
  const others = city.houses.filter((h) => h.id !== house.id);
  const [exiledId, setExiledId] = useState(others[0]?.id ?? "");
  const [resource, setResource] = useState<ResourceId>("grain");
  const [amount, setAmount] = useState("10");

  const action = (): ProposalAction | null => {
    switch (type) {
      case "set_tax":
        return { type, rate: Number(percent) / 100 };
      case "upgrade_fortification":
        return { type, target };
      case "upgrade_shared":
        return buildingId ? { type, buildingId } : null;
      case "grant_resources":
        return { type, houseId, resources: { [resource]: Number(amount) } };
      case "exile":
        return exiledId ? { type, houseId: exiledId } : null;
    }
  };

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (event) => {
        event.preventDefault();
        const a = action();
        if (a && (await propose(a))) onDone();
      }}
    >
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">{t("council.type")}</span>
        <select className={select} value={type} onChange={(e) => setType(e.target.value as FormType)}>
          {FORM_TYPES.map((x) => (
            <option
              key={x}
              value={x}
              disabled={(x === "upgrade_shared" && sharedBuildings.length === 0) || (x === "exile" && others.length === 0)}
            >
              {t(`council.type.${x}`)}
            </option>
          ))}
        </select>
      </label>

      {type === "set_tax" && (
        <Field
          label={t("council.taxPercent")}
          type="number"
          inputMode="numeric"
          min={BALANCE.council.minTaxRate * 100}
          max={BALANCE.council.maxTaxRate * 100}
          step={1}
          value={percent}
          onChange={(e) => setPercent(e.target.value)}
        />
      )}
      {type === "upgrade_fortification" && (
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">{t("council.target")}</span>
          <select className={select} value={target} onChange={(e) => setTarget(e.target.value as FortificationTarget)}>
            {(["walls", ...GATE_SIDES] as const).map((x) => (
              <option key={x} value={x}>
                {t(`fort.${x}`)}
              </option>
            ))}
          </select>
        </label>
      )}
      {type === "upgrade_shared" && (
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">{t("council.building")}</span>
          <select className={select} value={buildingId} onChange={(e) => setBuildingId(e.target.value)}>
            {sharedBuildings.map((b) => (
              <option key={b.id} value={b.id}>
                {t(`building.${b.type}`)} ({t("panel.level", { level: b.level })})
              </option>
            ))}
          </select>
        </label>
      )}
      {type === "grant_resources" && (
        <>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">{t("council.house")}</span>
            <select className={select} value={houseId} onChange={(e) => setHouseId(e.target.value)}>
              {city.houses.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium">{t("market.resource")}</span>
              <select className={select} value={resource} onChange={(e) => setResource(e.target.value as ResourceId)}>
                {RESOURCE_IDS.map((r) => (
                  <option key={r} value={r}>
                    {t(`resource.${r}`)}
                  </option>
                ))}
              </select>
            </label>
            <Field
              label={t("council.amount")}
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
        </>
      )}
      {type === "exile" && (
        <>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">{t("council.house")}</span>
            <select className={select} value={exiledId} onChange={(e) => setExiledId(e.target.value)}>
              {others.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-text-muted">{t("council.exileHint")}</p>
        </>
      )}
      <p className="text-xs text-text-muted">{t("council.plotHint")}</p>
      <div className="grid grid-cols-2 gap-2">
        <Button type="submit" variant="shared" disabled={pending}>
          {t("council.submit")}
        </Button>
        <Button variant="secondary" onClick={onDone}>
          {t("council.cancel")}
        </Button>
      </div>
    </form>
  );
}

function Fortifications({ city, now }: { city: CityView; now: number }) {
  const f = city.fortifications;
  return (
    <div className="text-sm text-text-muted">
      <p>
        {t("fort.walls.level", { level: f.walls })} · {t("fort.gates", f.gates)}
      </p>
      {f.work && (
        <p>{t("fort.work", { target: t(`fort.${f.work.target}`), time: formatDuration(f.work.completesAt - now) })}</p>
      )}
    </div>
  );
}

/** The council: open votes, a form for new proposals and the latest results. */
export function CouncilCard({ house }: { house: HouseView }) {
  const council = useAtomValue(councilAtom);
  const city = useAtomValue(cityAtom);
  const war = useAtomValue(warAtom);
  const now = useServerNow();
  const [creating, setCreating] = useState(false);
  if (!council || !city) return null;

  return (
    <Card className="border-shared/40">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold text-shared">{t("council.title")}</h2>
      </div>
      <p className="text-xs text-text-muted">
        {council.lord
          ? t("council.lordRules", { house: council.lord.name })
          : t("council.quorum", { quorum: formatAmount(council.quorum), voting: formatAmount(council.voting) })}
      </p>
      {council.open.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {council.open.map((p) => (
            <OpenProposal key={p.id} proposal={p} city={city} now={now} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-text-muted">{t("council.noVote")}</p>
      )}

      {creating ? (
        <ProposalForm city={city} house={house} onDone={() => setCreating(false)} />
      ) : (
        <Button variant="shared" onClick={() => setCreating(true)}>
          {t("council.new")}
        </Button>
      )}

      <Fortifications city={city} now={now} />

      {council.recent.length > 0 && (
        <details>
          <summary className="flex min-h-control cursor-pointer items-center text-sm font-semibold">{t("council.recent")}</summary>
          <ul className="flex flex-col gap-1 text-sm">
            {council.recent.map((p) => (
              <li key={p.id} className="flex justify-between gap-2">
                <span>{describeProposal(p.action, city, war)}</span>
                <span className={p.status === "passed" ? "text-shared" : "text-text-muted"} title={p.failure ? t(`error.${p.failure}`) : undefined}>
                  {t(`council.status.${p.status as "passed" | "rejected" | "failed"}`)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}
