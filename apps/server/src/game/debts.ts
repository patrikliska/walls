/**
 * Debts (M8): loans of silver between the houses of a city, secured by plots. Every action locks the city first,
 * then the houses it touches in id order (see `lockCity`), settles them up to now and saves them.
 */
import {
  loanDueAt,
  paySilver,
  propertyValue,
  settleLoanDue,
  transferBuildings,
  validateLoanRequest,
  type BuildingType,
  type LoanError,
  type PlotKind,
} from "@hradby/rules";
import type { LoanRequest, LoanView, LoansView } from "@hradby/shared";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import type { Clock } from "../clock.ts";
import type { Db, DbOrTx, Tx } from "../db/client.ts";
import { buildings, houses, loans, plots } from "../db/schema.ts";
import { scheduleEvent, type EventHandlers } from "../events/queue.ts";
import type { Change } from "../live/hub.ts";
import { loadHousesLocked, lockCity, saveHouse } from "./repository.ts";
import type { ServiceResult } from "./service.ts";

export const LOAN_DUE = "loan_due";

export type LoanRow = typeof loans.$inferSelect;
type Fail = { ok: false; error: LoanError | "not_found" };
const fail = (error: LoanError | "not_found"): Fail => ({ ok: false, error });
const RECENT_LOANS = 10;

/** Loans that still bind their pledge: asked for, or running. */
const BINDING = ["open", "active"] as const;

/** Plots of a city pledged to a loan that is asked for or running. */
export async function pledgedPlots(db: DbOrTx, cityId: string): Promise<Set<string>> {
  const rows = await db
    .select({ plotIds: loans.plotIds })
    .from(loans)
    .where(and(eq(loans.cityId, cityId), inArray(loans.status, [...BINDING])));
  return new Set(rows.flatMap((r) => r.plotIds));
}

/**
 * The borrower defaults: the lender takes the pledged plots the borrower still owns, with what stands on them.
 * The city lock is held. Returns the houses touched.
 */
export async function forfeitLoan(tx: Tx, loan: LoanRow, now: number): Promise<string[]> {
  if (!loan.lenderHouseId) throw new Error(`Loan ${loan.id} has no lender`);
  const loaded = await loadHousesLocked(tx, [loan.borrowerHouseId, loan.lenderHouseId]);
  const borrower = loaded.get(loan.borrowerHouseId);
  const lender = loaded.get(loan.lenderHouseId);
  if (!borrower || !lender) throw new Error(`Houses of loan ${loan.id} missing`);
  const owned = loan.plotIds.length
    ? await tx
        .select({ id: plots.id })
        .from(plots)
        .where(and(inArray(plots.id, loan.plotIds), eq(plots.ownerHouseId, loan.borrowerHouseId)))
    : [];
  const plotIds = new Set(owned.map((p) => p.id));
  const moved = transferBuildings(borrower.state, lender.state, plotIds, now);
  for (const b of moved.moved) {
    await tx.update(buildings).set({ houseId: lender.row.id, workOrder: b.order }).where(eq(buildings.id, b.id));
  }
  if (plotIds.size > 0) await tx.update(plots).set({ ownerHouseId: lender.row.id }).where(inArray(plots.id, [...plotIds]));
  await saveHouse(tx, borrower.row, moved.from);
  await saveHouse(tx, lender.row, moved.to);
  await tx.update(loans).set({ status: "defaulted", closedAt: new Date(now) }).where(eq(loans.id, loan.id));
  return [borrower.row.id, lender.row.id];
}

export function debtEventHandlers(): EventHandlers {
  return {
    /** The end of a loan's term: repaid from the borrower's silver, or the pledge passes to the lender. */
    [LOAN_DUE]: async (tx, event) => {
      const { loanId } = event.payload as { loanId: string };
      const now = event.dueAt.getTime();
      const [loan] = await tx.select().from(loans).where(eq(loans.id, loanId));
      if (!loan) return;
      await lockCity(tx, loan.cityId);
      const [current] = await tx.select().from(loans).where(eq(loans.id, loanId));
      // Repaid early, or settled when one of the houses was exiled.
      if (!current || current.status !== "active" || !current.lenderHouseId) return;
      const loaded = await loadHousesLocked(tx, [current.borrowerHouseId, current.lenderHouseId]);
      const borrower = loaded.get(current.borrowerHouseId);
      const lender = loaded.get(current.lenderHouseId);
      if (!borrower || !lender) throw new Error(`Houses of loan ${loanId} missing`);
      const due = settleLoanDue(borrower.state, lender.state, current.repay, now);
      if (due.outcome === "repaid") {
        await saveHouse(tx, borrower.row, due.borrower);
        await saveHouse(tx, lender.row, due.lender);
        await tx.update(loans).set({ status: "repaid", closedAt: new Date(now) }).where(eq(loans.id, loanId));
        return { cityId: current.cityId, city: ["loans"], houses: [...loaded.keys()] };
      }
      const touched = await forfeitLoan(tx, current, now);
      return { cityId: current.cityId, city: ["loans", "city", "influence", "council"], houses: touched };
    },
  };
}

export class DebtService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly publish: (change: Change) => void = () => {},
    private readonly onScheduled: (dueAt: number) => void = () => {},
  ) {}

  private async views(rows: LoanRow[]): Promise<LoanView[]> {
    if (rows.length === 0) return [];
    const houseIds = [...new Set(rows.flatMap((r) => [r.borrowerHouseId, r.lenderHouseId ?? r.borrowerHouseId]))];
    const plotIds = [...new Set(rows.flatMap((r) => r.plotIds))];
    const [names, plotRows, buildingRows] = await Promise.all([
      this.db.select({ id: houses.id, name: houses.name }).from(houses).where(inArray(houses.id, houseIds)),
      plotIds.length ? this.db.select().from(plots).where(inArray(plots.id, plotIds)) : Promise.resolve([]),
      plotIds.length ? this.db.select().from(buildings).where(inArray(buildings.plotId, plotIds)) : Promise.resolve([]),
    ]);
    const house = (id: string) => ({ id, name: names.find((n) => n.id === id)?.name ?? "" });
    return rows.map((r) => {
      const collateral = r.plotIds.flatMap((plotId) => {
        const plot = plotRows.find((p) => p.id === plotId);
        if (!plot) return [];
        const b = buildingRows.find((x) => x.plotId === plotId && x.level > 0);
        return [
          {
            plotId,
            x: plot.x,
            y: plot.y,
            kind: plot.kind as PlotKind,
            building: b ? { type: b.type as BuildingType, level: b.level } : null,
          },
        ];
      });
      return {
        id: r.id,
        borrower: house(r.borrowerHouseId),
        lender: r.lenderHouseId ? house(r.lenderHouseId) : null,
        amount: r.amount,
        repay: r.repay,
        termDays: r.termDays,
        status: r.status,
        createdAt: r.createdAt.getTime(),
        fundedAt: r.fundedAt?.getTime() ?? null,
        dueAt: r.dueAt?.getTime() ?? null,
        closedAt: r.closedAt?.getTime() ?? null,
        collateral,
        value: Math.round(
          propertyValue({
            plots: collateral.map((c) => c.kind),
            buildings: collateral.flatMap((c) => (c.building ? [c.building] : [])),
          }),
        ),
      };
    });
  }

  async getLoans(cityId: string, houseId: string): Promise<LoansView> {
    const mineWhere = or(eq(loans.borrowerHouseId, houseId), eq(loans.lenderHouseId, houseId));
    const [requests, running, recent] = await Promise.all([
      this.db.select().from(loans).where(and(eq(loans.cityId, cityId), eq(loans.status, "open"))).orderBy(desc(loans.createdAt)),
      this.db
        .select()
        .from(loans)
        .where(and(eq(loans.cityId, cityId), eq(loans.status, "active"), mineWhere))
        .orderBy(loans.dueAt),
      this.db
        .select()
        .from(loans)
        .where(and(eq(loans.cityId, cityId), inArray(loans.status, ["repaid", "defaulted", "void"]), mineWhere))
        .orderBy(desc(loans.closedAt))
        .limit(RECENT_LOANS),
    ]);
    const pledged = [...requests, ...running].filter((l) => l.borrowerHouseId === houseId).flatMap((l) => l.plotIds);
    return {
      cityId,
      requests: await this.views(requests),
      mine: await this.views(running),
      recent: await this.views(recent),
      pledgedPlotIds: [...new Set(pledged)],
    };
  }

  /** Runs a loan action under the city lock; `cityId` of the result is the city to notify. */
  private async act<T>(
    houseId: string,
    action: (tx: Tx, cityId: string, now: number) => Promise<{ ok: true; value: T; houses: string[]; scheduled?: number } | Fail>,
  ): Promise<ServiceResult<T>> {
    const now = this.clock.now();
    const outcome = await this.db.transaction(async (tx) => {
      const [house] = await tx.select({ cityId: houses.cityId }).from(houses).where(eq(houses.id, houseId));
      if (!house) return fail("not_found");
      await lockCity(tx, house.cityId);
      const result = await action(tx, house.cityId, now);
      return result.ok ? { ...result, cityId: house.cityId } : result;
    });
    if (!outcome.ok) return outcome;
    if (outcome.scheduled !== undefined) this.onScheduled(outcome.scheduled);
    this.publish({ cityId: outcome.cityId, city: ["loans"], houses: outcome.houses });
    return { ok: true, value: outcome.value };
  }

  /** Asks the city for a loan, pledging plots of the house's own. */
  request(houseId: string, input: LoanRequest): Promise<ServiceResult<{ id: string }>> {
    return this.act(houseId, async (tx, cityId, now) => {
      const plotIds = [...new Set(input.plotIds)];
      const owned = await tx.select({ id: plots.id, owner: plots.ownerHouseId }).from(plots).where(inArray(plots.id, plotIds));
      const pledged = await pledgedPlots(tx, cityId);
      const mine = await tx
        .select({ id: loans.id })
        .from(loans)
        .where(and(eq(loans.borrowerHouseId, houseId), inArray(loans.status, [...BINDING])));
      const error = validateLoanRequest(
        input,
        plotIds.map((id) => ({ ownedByHouse: owned.some((p) => p.id === id && p.owner === houseId), pledged: pledged.has(id) })),
        mine.length,
      );
      if (error) return fail(error);
      const [house] = await tx.select({ worldId: houses.worldId }).from(houses).where(eq(houses.id, houseId));
      const [row] = await tx
        .insert(loans)
        .values({
          worldId: house?.worldId ?? "",
          cityId,
          borrowerHouseId: houseId,
          amount: input.amount,
          repay: input.repay,
          termDays: input.termDays,
          plotIds,
          status: "open",
          createdAt: new Date(now),
        })
        .returning({ id: loans.id });
      if (!row) throw new Error("Loan insert returned nothing");
      return { ok: true, value: { id: row.id }, houses: [] };
    });
  }

  /** Withdraws a request nobody has taken up. */
  withdraw(houseId: string, loanId: string): Promise<ServiceResult<{ ok: true }>> {
    return this.act(houseId, async (tx, cityId, now) => {
      const [loan] = await tx.select().from(loans).where(eq(loans.id, loanId));
      if (!loan || loan.cityId !== cityId || loan.borrowerHouseId !== houseId) return fail("not_found");
      if (loan.status !== "open") return fail("loan_closed");
      await tx.update(loans).set({ status: "withdrawn", closedAt: new Date(now) }).where(eq(loans.id, loanId));
      return { ok: true, value: { ok: true }, houses: [] };
    });
  }

  /** Lends: pays the sum out to the borrower, and the term starts. */
  fund(houseId: string, loanId: string): Promise<ServiceResult<{ dueAt: number }>> {
    return this.act(houseId, async (tx, cityId, now) => {
      const [loan] = await tx.select().from(loans).where(eq(loans.id, loanId));
      if (!loan || loan.cityId !== cityId) return fail("not_found");
      if (loan.status !== "open") return fail("loan_closed");
      if (loan.borrowerHouseId === houseId) return fail("own_loan");
      const loaded = await loadHousesLocked(tx, [houseId, loan.borrowerHouseId]);
      const lender = loaded.get(houseId);
      const borrower = loaded.get(loan.borrowerHouseId);
      if (!lender || !borrower) return fail("not_found");
      const paid = paySilver(lender.state, borrower.state, loan.amount, now);
      if (!paid.ok) return fail(paid.error);
      await saveHouse(tx, lender.row, paid.payer);
      await saveHouse(tx, borrower.row, paid.payee);
      const dueAt = loanDueAt(now, loan.termDays);
      await tx
        .update(loans)
        .set({ status: "active", lenderHouseId: houseId, fundedAt: new Date(now), dueAt: new Date(dueAt) })
        .where(eq(loans.id, loanId));
      await scheduleEvent(tx, { worldId: loan.worldId, type: LOAN_DUE, dueAt, payload: { loanId } });
      return { ok: true, value: { dueAt }, houses: [...loaded.keys()], scheduled: dueAt };
    });
  }

  /** The borrower pays back before the end of the term; the pledge is free again. */
  repay(houseId: string, loanId: string): Promise<ServiceResult<{ ok: true }>> {
    return this.act(houseId, async (tx, cityId, now) => {
      const [loan] = await tx.select().from(loans).where(eq(loans.id, loanId));
      if (!loan || loan.cityId !== cityId || loan.borrowerHouseId !== houseId || !loan.lenderHouseId) return fail("not_found");
      if (loan.status !== "active") return fail("loan_closed");
      const loaded = await loadHousesLocked(tx, [houseId, loan.lenderHouseId]);
      const borrower = loaded.get(houseId);
      const lender = loaded.get(loan.lenderHouseId);
      if (!borrower || !lender) return fail("not_found");
      const paid = paySilver(borrower.state, lender.state, loan.repay, now);
      if (!paid.ok) return fail(paid.error);
      await saveHouse(tx, borrower.row, paid.payer);
      await saveHouse(tx, lender.row, paid.payee);
      await tx.update(loans).set({ status: "repaid", closedAt: new Date(now) }).where(eq(loans.id, loanId));
      return { ok: true, value: { ok: true }, houses: [...loaded.keys()] };
    });
  }
}
