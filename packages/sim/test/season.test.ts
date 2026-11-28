import { BALANCE } from "@hradby/rules";
import { describe, expect, it } from "vitest";
import { simulateSeason } from "../src/index.ts";

describe("simulateSeason", () => {
  it("is deterministic and spans one season", () => {
    const a = simulateSeason({ seed: 42, startAt: 1000 });
    const b = simulateSeason({ seed: 42, startAt: 1000 });
    expect(a).toEqual(b);
    expect(a.endAt - a.startAt).toBe(BALANCE.season.durationMs);
  });
});
