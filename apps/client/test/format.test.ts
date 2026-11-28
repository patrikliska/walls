import { describe, expect, it } from "vitest";
import { BALANCE } from "@hradby/rules";
import { formatDuration, formatRate } from "../src/format.ts";
import { t } from "../src/i18n/index.ts";

describe("format", () => {
  it("formats durations", () => {
    expect(formatDuration(5 * 60_000)).toBe("5:00");
    expect(formatDuration(3_600_000 + 61_000)).toBe("1:01:01");
    expect(formatDuration(-5)).toBe("0:00");
  });

  it("signs positive rates and shows them per real hour", () => {
    // 30 per game hour is SPEED times as much per real hour.
    expect(formatRate(30)).toBe(`+${30 * BALANCE.time.SPEED}`);
    expect(formatRate(-0.5)).toBe(`${-0.5 * BALANCE.time.SPEED}`);
    expect(formatRate(0)).toBe("0");
  });

  it("fills translation placeholders", () => {
    expect(t("panel.level", { level: 3 })).toBe("úroveň 3");
  });
});
