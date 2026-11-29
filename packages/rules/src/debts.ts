/**
 * Debts (M8): loans of silver between the houses of a city, secured by plots. Pure: the caller supplies the time
 * and the houses' states, and stores what comes back.
 */
import { BALANCE } from "./balance.ts";
import { settle } from "./economy.ts";
import { credit, debit, type BuildingState, type HouseState } from "./house.ts";

const L = BALANCE.loans;

export interface LoanTerms {
  /** Silver the lender pays out. */
  amount: number;
  /** Silver the borrower pays back at the end of the term. */
  repay: number;
  /** Length of the loan in whole game days. */
  termDays: number;
}

export type LoanError =
  | "invalid_loan"
  | "too_many_loans"
  | "no_collateral"
  | "plot_not_owned"
  | "plot_pledged"
  | "not_enough_resources"
  | "own_loan"
  | "loan_closed";

/** Checks the terms of a loan request and the plots pledged for it. */
export function validateLoanRequest(
  terms: LoanTerms,
  collateral: readonly { ownedByHouse: boolean; pledged: boolean }[],
  loansAsBorrower: number,
): LoanError | null {
  const { amount, repay, termDays } = terms;
  const whole = [amount, repay, termDays].every(Number.isInteger);
  if (!whole || amount < 1 || amount > L.maxAmount || repay < amount || repay > amount * L.maxRepayFactor) {
    return "invalid_loan";
  }
  if (termDays < L.minTermDays || termDays > L.maxTermDays) return "invalid_loan";
  if (loansAsBorrower >= L.maxPerHouse) return "too_many_loans";
  if (collateral.length === 0) return "no_collateral";
  if (collateral.some((p) => !p.ownedByHouse)) return "plot_not_owned";
  if (collateral.some((p) => p.pledged)) return "plot_pledged";
  return null;
}

export function loanDueAt(fundedAt: number, termDays: number): number {
  return fundedAt + termDays * BALANCE.time.DAY_MS;
}

/** Silver moving between two houses, both settled up to `now` first. */
export function paySilver(
  payer: HouseState,
  payee: HouseState,
  silver: number,
  now: number,
): { ok: true; payer: HouseState; payee: HouseState } | { ok: false; error: "not_enough_resources" } {
  const from = settle(payer, now);
  if (from.resources.silver + 1e-6 < silver) return { ok: false, error: "not_enough_resources" };
  return { ok: true, payer: debit(from, { silver }), payee: credit(settle(payee, now), { silver }) };
}

/**
 * The end of a loan's term: the borrower pays back if it has the silver, otherwise it defaults and the lender
 * takes the pledged plots (see `transferBuildings` for what stands on them).
 */
export function settleLoanDue(
  borrower: HouseState,
  lender: HouseState,
  repay: number,
  now: number,
): { outcome: "repaid" | "defaulted"; borrower: HouseState; lender: HouseState } {
  const paid = paySilver(borrower, lender, repay, now);
  if (paid.ok) return { outcome: "repaid", borrower: paid.payer, lender: paid.payee };
  return { outcome: "defaulted", borrower: settle(borrower, now), lender: settle(lender, now) };
}

/**
 * Moves the buildings standing on `plotIds` from one house to another (a forfeited pledge), both settled up to
 * `now` first because their rates change. The new owner's own buildings keep their workers first; the ones it
 * receives queue after them. A construction or upgrade still running goes along and finishes for the new owner.
 */
export function transferBuildings(
  from: HouseState,
  to: HouseState,
  plotIds: ReadonlySet<string>,
  now: number,
): { from: HouseState; to: HouseState; moved: BuildingState[] } {
  const giver = settle(from, now);
  const taker = settle(to, now);
  const after = Math.max(-1, ...taker.buildings.map((b) => b.order)) + 1;
  const moved = giver.buildings
    .filter((b) => plotIds.has(b.plotId))
    .toSorted((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    .map((b, i) => ({ ...b, order: after + i }));
  return {
    from: { ...giver, buildings: giver.buildings.filter((b) => !plotIds.has(b.plotId)) },
    to: { ...taker, buildings: [...taker.buildings, ...moved] },
    moved,
  };
}
