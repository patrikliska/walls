import { describe, expect, it } from "vitest";
import {
  BALANCE,
  completeConstruction,
  levelBuildTime,
  levelCost,
  startConstruction,
  startUpgrade,
  type PlotInfo,
} from "../src/index.ts";
import { HOUR, building, house } from "./helpers.ts";

const cityPlot: PlotInfo = { id: "c1", kind: "city", ownedByHouse: true };
const ruralPlot: PlotInfo = { id: "r1", kind: "rural", ownedByHouse: true };
const rich = { wood: 400, stone: 400, iron: 100, bread: 100 };

describe("startConstruction", () => {
  it("pays the cost and schedules completion", () => {
    const h = house([building("home")], rich);
    const result = startConstruction(h, { plot: cityPlot, type: "mill", buildingId: "m1" }, HOUR);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { house: after, building: mill } = result.value;
    expect(mill).toMatchObject({ status: "constructing", level: 0, completesAt: HOUR + BALANCE.buildings.mill.buildTimeMs });
    expect(after.resources.wood).toBe(rich.wood - BALANCE.buildings.mill.cost.wood);
    expect(after.settledAt).toBe(HOUR);
  });

  it.each([
    [{ ...cityPlot, ownedByHouse: false }, "mill", "plot_not_owned"],
    [ruralPlot, "mill", "wrong_plot_kind"],
    [cityPlot, "field", "wrong_plot_kind"],
  ] as const)("rejects %o with %s", (plot, type, error) => {
    const result = startConstruction(house([], rich), { plot, type, buildingId: "x" }, 0);
    expect(result).toEqual({ ok: false, error });
  });

  it("rejects an occupied plot", () => {
    const h = house([building("home", 1, { plotId: cityPlot.id })], rich);
    expect(startConstruction(h, { plot: cityPlot, type: "mill", buildingId: "x" }, 0)).toEqual({
      ok: false,
      error: "plot_occupied",
    });
  });

  it("rejects when resources are short", () => {
    const result = startConstruction(house([], { wood: 1 }), { plot: cityPlot, type: "mill", buildingId: "x" }, 0);
    expect(result).toEqual({ ok: false, error: "not_enough_resources" });
  });

  it("allows only one construction at a time", () => {
    const h = house([building("home", 0, { status: "constructing", completesAt: HOUR })], rich);
    expect(startConstruction(h, { plot: cityPlot, type: "mill", buildingId: "x" }, 0)).toEqual({
      ok: false,
      error: "no_construction_slot",
    });
  });
});

describe("upgrades and completion", () => {
  it("costs more and takes longer at higher levels", () => {
    expect(levelCost("mill", 2).wood).toBe(Math.ceil(BALANCE.buildings.mill.cost.wood * BALANCE.levels.costGrowth));
    expect(levelBuildTime("mill", 2)).toBeGreaterThan(levelBuildTime("mill", 1));
  });

  it("keeps producing at the old level while upgrading and raises the level on completion", () => {
    const field = building("field", 1, { id: "f" });
    const h = house([building("home"), field], rich);
    const started = startUpgrade(h, "f", 0);
    if (!started.ok) throw new Error(started.error);
    const dueAt = started.value.building.completesAt ?? 0;

    const done = completeConstruction(started.value.house, "f", dueAt);
    if (!done.ok) throw new Error(done.error);
    const upgraded = done.value.buildings.find((b) => b.id === "f");
    expect(upgraded).toMatchObject({ level: 2, status: "active", completesAt: null });
    expect(done.value.resources.grain).toBeCloseTo((BALANCE.buildings.field.outputs.grain * dueAt) / HOUR);
  });

  it("refuses to upgrade past the maximum level", () => {
    const h = house([building("field", BALANCE.levels.max, { id: "f" })], rich);
    expect(startUpgrade(h, "f", 0)).toEqual({ ok: false, error: "max_level" });
  });

  it("treats completing an already finished building as a no-op", () => {
    const h = house([building("field", 1, { id: "f" })], rich);
    expect(completeConstruction(h, "f", HOUR)).toEqual({ ok: true, value: h });
  });
});
