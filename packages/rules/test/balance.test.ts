import { describe, expect, it } from "vitest";
import { BALANCE } from "../src/index.ts";

describe("BALANCE", () => {
  it("keeps the tax rate and quorum between 0 and 1", () => {
    expect(BALANCE.treasury.defaultTaxRate).toBeGreaterThan(0);
    expect(BALANCE.treasury.defaultTaxRate).toBeLessThan(1);
    expect(BALANCE.council.quorumShare).toBeGreaterThan(0);
    expect(BALANCE.council.quorumShare).toBeLessThanOrEqual(1);
  });

  it("makes siege votes shorter than peace votes", () => {
    expect(BALANCE.council.siegeVoteDurationMs).toBeLessThan(BALANCE.council.voteDurationMs);
  });
});
