import { BALANCE } from "@hradby/rules";
import type { HouseView, LoanView } from "@hradby/shared";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { formatAmount, formatLongDuration } from "../format.ts";
import { t } from "../i18n/index.ts";
import { loansAtom, myPlotsAtom } from "../state.ts";
import { useActions } from "../useGame.ts";
import { useServerNow } from "../useNow.ts";
import { Button, Card, Field } from "./ui.tsx";

const L = BALANCE.loans;

/** What a pledge is: its plots and what stands on them, in one line. */
function collateralLine(loan: LoanView): string {
  return loan.collateral
    .map((c) =>
      c.building
        ? t("loan.collateralBuilding", { building: t(`building.${c.building.type}`), level: c.building.level })
        : t(`plot.${c.kind}`),
    )
    .join(", ");
}

function LoanTerms({ loan }: { loan: LoanView }) {
  return (
    <>
      <p className="text-sm tabular-nums">
        {t("loan.terms", { amount: formatAmount(loan.amount), repay: formatAmount(loan.repay), days: loan.termDays })}
      </p>
      <p className="text-sm text-text-muted">
        {t("loan.collateral", { plots: collateralLine(loan), value: formatAmount(loan.value) })}
      </p>
    </>
  );
}

function RequestForm() {
  const { requestLoan, pending } = useActions();
  const loans = useAtomValue(loansAtom);
  const plots = useAtomValue(myPlotsAtom);
  const [amount, setAmount] = useState("200");
  const [repay, setRepay] = useState("240");
  const [days, setDays] = useState("3");
  const [pledged, setPledged] = useState<string[]>([]);
  const [sent, setSent] = useState(false);
  const taken = new Set(loans?.pledgedPlotIds ?? []);
  const free = plots.filter((p) => !taken.has(p.plot.id));
  const [a, r, d] = [Number(amount), Number(repay), Number(days)];
  const valid =
    [a, r, d].every(Number.isInteger) &&
    a >= 1 &&
    a <= L.maxAmount &&
    r >= a &&
    r <= a * L.maxRepayFactor &&
    d >= L.minTermDays &&
    d <= L.maxTermDays &&
    pledged.length > 0;

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setSent(false);
        if (await requestLoan({ amount: a, repay: r, termDays: d, plotIds: pledged })) {
          setSent(true);
          setPledged([]);
        }
      }}
    >
      <div className="grid grid-cols-3 gap-2">
        <Field label={t("loan.amount")} type="number" inputMode="numeric" min={1} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
        <Field label={t("loan.repay")} type="number" inputMode="numeric" min={1} step={1} value={repay} onChange={(e) => setRepay(e.target.value)} />
        <Field
          label={t("loan.days")}
          type="number"
          inputMode="numeric"
          min={L.minTermDays}
          max={L.maxTermDays}
          step={1}
          value={days}
          onChange={(e) => setDays(e.target.value)}
        />
      </div>
      {Number.isInteger(d) && d >= L.minTermDays && (
        <p className="text-xs text-text-muted">{t("loan.realTime", { hours: BALANCE.time.DAY_MS / 3_600_000, time: formatLongDuration(d * BALANCE.time.DAY_MS) })}</p>
      )}
      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-medium">{t("loan.pledge")}</legend>
        {free.length === 0 && <p className="text-sm text-text-muted">{t("loan.noPlots")}</p>}
        {free.map(({ plot, building }) => (
          <label key={plot.id} className="flex min-h-control items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-5"
              checked={pledged.includes(plot.id)}
              onChange={(e) => setPledged((list) => (e.target.checked ? [...list, plot.id] : list.filter((id) => id !== plot.id)))}
            />
            {building
              ? t("loan.collateralBuilding", { building: t(`building.${building.type}`), level: building.level })
              : t(`plot.${plot.kind}`)}
          </label>
        ))}
      </fieldset>
      <p className="text-xs text-text-muted">{t("loan.hint")}</p>
      <Button type="submit" disabled={pending || !valid}>
        {t("loan.ask")}
      </Button>
      {sent && (
        <p role="status" className="text-sm">
          {t("loan.asked")}
        </p>
      )}
    </form>
  );
}

/** Debts (M8): asking for a loan, lending to others, paying back. */
export function DebtsPanel({ house }: { house: HouseView }) {
  const loans = useAtomValue(loansAtom);
  const { fundLoan, repayLoan, withdrawLoan, pending } = useActions();
  const now = useServerNow();
  if (!loans) return null;
  const mine = (loan: LoanView) => loan.borrower.id === house.id;

  return (
    <>
      {loans.mine.length > 0 && (
        <Card className="border-own/40">
          <h2 className="text-lg font-semibold">{t("loan.running")}</h2>
          <ul className="flex flex-col gap-2">
            {loans.mine.map((loan) => (
              <li key={loan.id} className="flex flex-col gap-1 rounded-md border border-border p-3">
                <p className="font-medium">
                  {mine(loan)
                    ? t("loan.owe", { house: loan.lender?.name ?? "?" })
                    : t("loan.owed", { house: loan.borrower.name })}
                </p>
                <LoanTerms loan={loan} />
                <p className="text-sm">{t("loan.dueIn", { time: formatLongDuration((loan.dueAt ?? now) - now) })}</p>
                {mine(loan) && (
                  <>
                    <p className="text-xs text-text-muted">{t("loan.autoRepay")}</p>
                    <Button disabled={pending} onClick={() => void repayLoan(loan.id)}>
                      {t("loan.repayNow", { silver: formatAmount(loan.repay) })}
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <h2 className="text-lg font-semibold">{t("loan.requests")}</h2>
        {loans.requests.length === 0 ? (
          <p className="text-sm text-text-muted">{t("loan.noRequests")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {loans.requests.map((loan) => (
              <li key={loan.id} className="flex flex-col gap-1 rounded-md border border-border p-3">
                <p className="font-medium">{mine(loan) ? t("loan.myRequest") : t("loan.asks", { house: loan.borrower.name })}</p>
                <LoanTerms loan={loan} />
                {mine(loan) ? (
                  <Button variant="secondary" disabled={pending} onClick={() => void withdrawLoan(loan.id)}>
                    {t("loan.withdraw")}
                  </Button>
                ) : (
                  <Button disabled={pending || house.resources.silver < loan.amount} onClick={() => void fundLoan(loan.id)}>
                    {t("loan.lend", { silver: formatAmount(loan.amount) })}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="text-lg font-semibold">{t("loan.new")}</h2>
        <RequestForm />
      </Card>

      {loans.recent.length > 0 && (
        <Card>
          <details>
            <summary className="flex min-h-control cursor-pointer items-center text-sm font-semibold">{t("loan.recent")}</summary>
            <ul className="flex flex-col gap-1 text-sm">
              {loans.recent.map((loan) => (
                <li key={loan.id} className="flex justify-between gap-2">
                  <span>
                    {mine(loan) ? loan.lender?.name : loan.borrower.name} · {formatAmount(loan.amount)}
                  </span>
                  <span className={loan.status === "defaulted" ? "text-danger" : "text-text-muted"}>
                    {t(`loan.status.${loan.status as "repaid" | "defaulted" | "void"}`)}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        </Card>
      )}
    </>
  );
}
