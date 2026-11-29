import { describe, expect, it } from "vitest";
import {
  BALANCE,
  loanDueAt,
  paySilver,
  settleLoanDue,
  transferBuildings,
  validateLoanRequest,
} from "../src/index.ts";
import { building, house } from "./helpers.ts";

const plot = { ownedByHouse: true, pledged: false };

describe("validateLoanRequest", () => {
  it("accepts sensible terms with an owned, unpledged plot", () => {
    expect(validateLoanRequest({ amount: 500, repay: 600, termDays: 3 }, [plot], 0)).toBeNull();
  });

  it("refuses bad sums, repayments and terms", () => {
    expect(validateLoanRequest({ amount: 0, repay: 10, termDays: 3 }, [plot], 0)).toBe("invalid_loan");
    expect(validateLoanRequest({ amount: 100, repay: 99, termDays: 3 }, [plot], 0)).toBe("invalid_loan");
    expect(validateLoanRequest({ amount: 100, repay: 100 * BALANCE.loans.maxRepayFactor + 1, termDays: 3 }, [plot], 0)).toBe(
      "invalid_loan",
    );
    expect(validateLoanRequest({ amount: 100, repay: 110, termDays: 0 }, [plot], 0)).toBe("invalid_loan");
    expect(validateLoanRequest({ amount: 100, repay: 110, termDays: BALANCE.loans.maxTermDays + 1 }, [plot], 0)).toBe(
      "invalid_loan",
    );
    expect(validateLoanRequest({ amount: 100.5, repay: 110, termDays: 2 }, [plot], 0)).toBe("invalid_loan");
  });

  it("needs collateral the house owns and has not pledged yet, and caps the loans of a house", () => {
    const terms = { amount: 100, repay: 120, termDays: 2 };
    expect(validateLoanRequest(terms, [], 0)).toBe("no_collateral");
    expect(validateLoanRequest(terms, [{ ownedByHouse: false, pledged: false }], 0)).toBe("plot_not_owned");
    expect(validateLoanRequest(terms, [{ ownedByHouse: true, pledged: true }], 0)).toBe("plot_pledged");
    expect(validateLoanRequest(terms, [plot], BALANCE.loans.maxPerHouse)).toBe("too_many_loans");
  });
});

describe("paying back", () => {
  it("runs for whole game days from when it was funded", () => {
    expect(loanDueAt(1000, 3)).toBe(1000 + 3 * BALANCE.time.DAY_MS);
  });

  it("moves silver between houses, or refuses when the payer is short", () => {
    const paid = paySilver(house([], { silver: 300 }), house([], { silver: 10 }), 200, 0);
    expect(paid.ok && paid.payer.resources.silver).toBe(100);
    expect(paid.ok && paid.payee.resources.silver).toBe(210);
    expect(paySilver(house([], { silver: 50 }), house([]), 200, 0)).toEqual({ ok: false, error: "not_enough_resources" });
  });

  it("repays at the end of the term when the borrower has the silver, otherwise defaults", () => {
    const repaid = settleLoanDue(house([], { silver: 700 }), house([], { silver: 0 }), 600, 0);
    expect(repaid.outcome).toBe("repaid");
    expect(repaid.borrower.resources.silver).toBe(100);
    expect(repaid.lender.resources.silver).toBe(600);

    const defaulted = settleLoanDue(house([], { silver: 500 }), house([], { silver: 0 }), 600, 0);
    expect(defaulted.outcome).toBe("defaulted");
    // A defaulting borrower keeps its silver; the lender takes the pledge instead.
    expect(defaulted.borrower.resources.silver).toBe(500);
    expect(defaulted.lender.resources.silver).toBe(0);
  });
});

describe("transferBuildings", () => {
  it("moves the buildings on the pledged plots, queued after the new owner's own", () => {
    const mill = building("mill", 3);
    const home = building("home", 2);
    const upgrading = building("bakery", 1, { status: "upgrading", completesAt: 5000 });
    const own = building("field", 1, { order: 7 });
    const result = transferBuildings(
      house([mill, home, upgrading]),
      house([own]),
      new Set([mill.plotId, upgrading.plotId]),
      0,
    );
    expect(result.from.buildings.map((b) => b.id)).toEqual([home.id]);
    expect(result.to.buildings.map((b) => b.id)).toEqual([own.id, mill.id, upgrading.id]);
    expect(result.to.buildings.find((b) => b.id === mill.id)?.level).toBe(3);
    // A running upgrade goes along and finishes for the new owner.
    expect(result.to.buildings.find((b) => b.id === upgrading.id)).toMatchObject({ status: "upgrading", completesAt: 5000 });
    expect(result.moved.map((b) => b.order)).toEqual([8, 9]);
  });
});
