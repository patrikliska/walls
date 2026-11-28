import { describe, expect, it } from "vitest";
import {
  BALANCE,
  everyoneVoted,
  fortificationCost,
  fortificationTime,
  payFromTreasury,
  quorumFor,
  sharedBuildingCost,
  tally,
  validateTaxRate,
  voteDuration,
  withResources,
} from "../src/index.ts";

const votes = (yes: number, no: number) => [
  ...Array.from({ length: yes }, () => ({ choice: "yes" as const })),
  ...Array.from({ length: no }, () => ({ choice: "no" as const })),
];

describe("tally", () => {
  it("passes with a majority of votes cast once the quorum is met", () => {
    expect(tally(votes(6, 4), 50)).toMatchObject({ yes: 6, no: 4, quorum: 10, quorumMet: true, passed: true });
  });

  it("fails without quorum even if everyone who voted said yes", () => {
    expect(tally(votes(9, 0), 50)).toMatchObject({ quorumMet: false, passed: false });
  });

  it("fails on a tie", () => {
    expect(tally(votes(5, 5), 20).passed).toBe(false);
  });

  it("needs at least one vote in a tiny city", () => {
    expect(quorumFor(1)).toBe(1);
    expect(tally([], 1).passed).toBe(false);
    expect(tally(votes(1, 0), 1).passed).toBe(true);
  });

  it("can end early once every house has voted", () => {
    expect(everyoneVoted(3, 3)).toBe(true);
    expect(everyoneVoted(2, 3)).toBe(false);
  });
});

describe("council rules", () => {
  it("votes faster during a siege", () => {
    expect(voteDuration(true)).toBeLessThan(voteDuration(false));
    expect(voteDuration(false)).toBe(BALANCE.council.voteDurationMs);
  });

  it("accepts whole-percent tax rates within limits", () => {
    expect(validateTaxRate(0.2)).toBeNull();
    expect(validateTaxRate(0)).toBeNull();
    expect(validateTaxRate(0.125)).toBe("invalid_tax_rate");
    expect(validateTaxRate(BALANCE.council.maxTaxRate + 0.01)).toBe("invalid_tax_rate");
    expect(validateTaxRate(-0.01)).toBe("invalid_tax_rate");
  });

  it("prices shared buildings and fortifications by level", () => {
    expect(sharedBuildingCost("granary", 1).wood).toBe(BALANCE.sharedBuildings.granary.cost.wood);
    expect(sharedBuildingCost("granary", 2).wood).toBeGreaterThan(sharedBuildingCost("granary", 1).wood);
    expect(fortificationCost("walls", 2).stone).toBe(BALANCE.fortifications.walls.cost.stone);
    expect(fortificationTime("north", 3)).toBeGreaterThan(fortificationTime("north", 2));
  });

  it("pays from the treasury only what it has", () => {
    const treasury = withResources({ wood: 100, stone: 50 });
    const paid = payFromTreasury(treasury, { wood: 60 });
    expect(paid.ok && paid.value.wood).toBe(40);
    expect(payFromTreasury(treasury, { stone: 51 })).toEqual({ ok: false, error: "treasury_short" });
  });
});
