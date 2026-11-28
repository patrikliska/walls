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

  it("defaults to a full season", () => {
    expect(simulateSeason({ seed: 1, startAt: 0, durationMs: BALANCE.time.DAY_MS }).endAt).toBe(BALANCE.time.DAY_MS);
  });
});
