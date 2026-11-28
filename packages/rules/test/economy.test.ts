import { describe, expect, it } from "vitest";
import { BALANCE, computeFlows, settle } from "../src/index.ts";
import { HOUR, building, house } from "./helpers.ts";

const field = BALANCE.buildings.field.outputs.grain;
const millIn = BALANCE.buildings.mill.inputs.grain;
const millOut = BALANCE.buildings.mill.outputs.flour;
const breadPerHome = BALANCE.buildings.home.residents * BALANCE.economy.breadPerResidentPerHour;

describe("settle", () => {
  it("adds production over time", () => {
    const h = house([building("home"), building("field")], { bread: 100 });
    const after = settle(h, 2 * HOUR);
    expect(after.resources.grain).toBeCloseTo(2 * field);
    expect(after.resources.bread).toBeCloseTo(100 - 2 * breadPerHome);
    expect(after.settledAt).toBe(2 * HOUR);
  });

  it("stops a consumer when its input runs out, splitting the interval exactly", () => {
    const h = house([building("home"), building("mill")], { grain: millIn, bread: 100 });
    const after = settle(h, 3 * HOUR);
    expect(after.resources.grain).toBe(0);
    expect(after.resources.flour).toBeCloseTo(millOut);
  });

  it("runs a consumer of an empty resource at the pace of its supply", () => {
    // Two fields and two mills per home would need more workers; one field feeds one mill exactly.
    const h = house([building("home", 2), building("field"), building("mill"), building("mill")], { bread: 100 });
    const flows = computeFlows(h, h.resources);
    expect(flows.rates.grain).toBe(0);
    expect(flows.production.flour).toBeCloseTo(field * (millOut / millIn));
    const mills = flows.buildings.filter((b) => b.efficiency < 1);
    expect(mills).toHaveLength(2);
  });

  it("gives the same result whether settled once or in steps", () => {
    const h = house([building("home"), building("field"), building("mill")], { grain: 10, bread: 20 });
    const direct = settle(h, 5 * HOUR);
    const stepped = settle(settle(settle(h, 0.7 * HOUR), 2.3 * HOUR), 5 * HOUR);
    for (const [r, amount] of Object.entries(direct.resources)) {
      expect(stepped.resources[r as keyof typeof direct.resources]).toBeCloseTo(amount, 6);
    }
  });

  it("caps resources at storage capacity and warehouses raise it", () => {
    const h = house([building("home"), building("field")], { grain: 490, bread: 1000 });
    expect(settle(h, 10 * HOUR).resources.grain).toBe(BALANCE.economy.baseStorage);

    const withWarehouse = house([building("home"), building("field"), building("warehouse")], { grain: 490, bread: 1000 });
    expect(settle(withWarehouse, 10 * HOUR).resources.grain).toBeCloseTo(490 + 10 * field);
  });

  it("leaves silver uncapped", () => {
    const h = house([], { silver: 10_000 });
    expect(settle(h, HOUR).resources.silver).toBe(10_000);
  });

  it("staffs buildings in order and runs the last one partially", () => {
    // 12 residents, retinue 9 -> 3 workers; first field gets 2, second gets 1 of 2.
    const h = house([building("home"), building("field"), building("field")], { bread: 100 }, 9);
    const flows = computeFlows(h, h.resources);
    expect(flows.buildings.map((b) => b.staffing)).toEqual([1, 1, 0.5]);
    expect(flows.rates.grain).toBeCloseTo(1.5 * field);
  });

  it("reports hunger when bread runs out", () => {
    const h = house([building("home")], { bread: breadPerHome });
    const after = settle(h, 3 * HOUR);
    expect(after.resources.bread).toBe(0);
    expect(computeFlows(after, after.resources).fed).toBe(0);
  });

  it("does not move backwards in time", () => {
    const h = { ...house([building("field")]), settledAt: 5 * HOUR };
    expect(settle(h, HOUR)).toBe(h);
  });
});
