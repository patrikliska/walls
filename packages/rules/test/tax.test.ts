import { describe, expect, it } from "vitest";
import { BALANCE, computeFlows, nextFlowChange, settle } from "../src/index.ts";
import { HOUR, building, house } from "./helpers.ts";

const field = BALANCE.buildings.field.outputs.grain;

describe("tax", () => {
  it("hands a share of production to the treasury", () => {
    const h = house([building("home"), building("field")], { bread: 100 }, 0, 0.15);
    const after = settle(h, 2 * HOUR);
    expect(after.resources.grain).toBeCloseTo(2 * field * 0.85);
    expect(after.taxOwed.grain).toBeCloseTo(2 * field * 0.15);
  });

  it("taxes what is actually produced when an input runs short", () => {
    // One field feeds one mill; the mill can only use the grain left after tax.
    const h = house([building("home"), building("field"), building("mill")], { bread: 100 }, 0, 0.2);
    const flows = computeFlows(h, h.resources);
    const millInput = field * 0.8;
    const millOutput = (millInput / BALANCE.buildings.mill.inputs.grain) * BALANCE.buildings.mill.outputs.flour;
    expect(flows.rates.grain).toBe(0);
    expect(flows.tax.grain).toBeCloseTo(field * 0.2);
    expect(flows.tax.flour).toBeCloseTo(millOutput * 0.2);
    expect(flows.production.flour).toBeCloseTo(millOutput * 0.8);
  });

  it("accumulates tax across settles", () => {
    const h = house([building("home"), building("field")], { bread: 100 }, 0, 0.15);
    expect(settle(settle(h, HOUR), 3 * HOUR).taxOwed.grain).toBeCloseTo(settle(h, 3 * HOUR).taxOwed.grain);
  });
});

describe("nextFlowChange", () => {
  it("is the moment the first resource runs out", () => {
    const breadPerHour = BALANCE.buildings.home.residents * BALANCE.economy.breadPerResidentPerHour;
    const h = house([building("home")], { bread: breadPerHour * 2 });
    expect(nextFlowChange(h)).toBe(2 * HOUR);
  });

  it("is null when nothing runs out", () => {
    expect(nextFlowChange(house([building("field")]))).toBeNull();
  });
});
