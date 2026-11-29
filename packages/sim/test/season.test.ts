import { BALANCE } from "@hradby/rules";
import { describe, expect, it } from "vitest";
import { simulateSeason } from "../src/index.ts";

const WEEK = 7 * BALANCE.time.DAY_MS;

describe("simulateSeason", () => {
  it("is deterministic for a seed", () => {
    const options = { seed: 42, startAt: 1000, durationMs: WEEK, cities: 2, housesPerCity: 4 };
    expect(simulateSeason(options)).toEqual(simulateSeason(options));
  });

  it("spans the season and the bots build, trade and fill the treasury", () => {
    const r = simulateSeason({ seed: 1, startAt: 0, durationMs: 2 * WEEK, cities: 2, housesPerCity: 4 });
    expect(r.endAt - r.startAt).toBe(2 * WEEK);
    const first = r.snapshots[0];
    const last = r.snapshots.at(-1);
    expect(last?.buildingLevels).toBeGreaterThan(first?.buildingLevels ?? 0);
    expect(last?.treasury).toBeGreaterThan(0);
    expect(r.economy.traded).toBeGreaterThan(0);
    expect(r.ranking).toHaveLength(2);
  });

  it("lets bots borrow, default, exile and gather in camps that grow (M8)", () => {
    const r = simulateSeason({ seed: 1, startAt: 0, durationMs: 4 * WEEK, cities: 2, housesPerCity: 8, exileFear: 0.15 });
    expect(r.debts.loans).toBeGreaterThan(0);
    expect(r.debts.repaid + r.debts.defaulted).toBeGreaterThan(0);
    expect(r.debts.forfeitedPlots).toBeGreaterThan(0);
    expect(r.exile.exiles).toBeGreaterThan(0);
    expect(r.exile.camps).toBeGreaterThan(0);
    expect(r.exile.camps).toBeLessThanOrEqual(r.exile.exiles);
    expect(r.exile.grown).toBeGreaterThan(0);
    // Exiles in camps are outside the war, so the ranking lists the camps as cities too.
    expect(r.ranking.length).toBe(2 + r.exile.camps);
  }, 60_000);

  it("leaves loans and exile out when switched off", () => {
    const r = simulateSeason({ seed: 1, startAt: 0, durationMs: 2 * WEEK, cities: 2, housesPerCity: 6, loans: false, exile: false });
    expect(r.debts.loans).toBe(0);
    expect(r.exile.exiles).toBe(0);
  });

  it("defaults to a full season", () => {
    expect(simulateSeason({ seed: 1, startAt: 0, durationMs: BALANCE.time.DAY_MS }).endAt).toBe(BALANCE.time.DAY_MS);
  });
});
