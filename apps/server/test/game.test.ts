import { BALANCE } from "@hradby/rules";
import type { CityView, HouseView } from "@hradby/shared";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scheduledEvents } from "../src/db/schema.ts";
import { createTestGame, type TestGame, type TestPlayer } from "./fixtures.ts";

let game: TestGame;
let me: TestPlayer;

beforeEach(async () => {
  game = await createTestGame();
  me = await game.player();
});

afterEach(async () => {
  await game.close();
});

async function getHouse(player = me): Promise<HouseView> {
  const response = await player.request("GET", "/api/house");
  expect(response.statusCode).toBe(200);
  return response.json();
}

async function freeCityPlot(player = me): Promise<string> {
  const city: CityView = (await player.request("GET", "/api/city")).json();
  const used = new Set(city.buildings.map((b) => b.plotId));
  const plot = city.plots.find((p) => p.ownerHouseId === player.house.id && p.kind === "city" && !used.has(p.id));
  if (!plot) throw new Error("No free city plot");
  return plot.id;
}

describe("a new house", () => {
  it("starts with its plots, a home and starting resources", async () => {
    const house = await getHouse();
    expect(house.buildings.map((b) => b.type)).toEqual(["home"]);
    expect(house.resources.wood).toBe(BALANCE.house.startingResources.wood);

    const city: CityView = (await me.request("GET", "/api/city")).json();
    const owned = city.plots.filter((p) => p.ownerHouseId === me.house.id);
    expect(owned.filter((p) => p.kind === "city")).toHaveLength(BALANCE.house.startingCityPlots);
    expect(owned.filter((p) => p.kind === "rural")).toHaveLength(BALANCE.house.startingRuralPlots);
  });

  it("computes resources lazily as time passes", async () => {
    const before = await getHouse();
    game.clock.advance(BALANCE.time.HOUR_MS);
    const after = await getHouse();
    expect(after.resources.bread).toBeCloseTo(before.resources.bread + before.rates.bread);
  });
});

describe("building", () => {
  it("pays, schedules an event and finishes when the event is due", async () => {
    const plotId = await freeCityPlot();
    const response = await me.request("POST", "/api/house/build", { plotId, type: "mill" });
    expect(response.statusCode).toBe(200);
    const started: HouseView = response.json();
    const mill = started.buildings.find((b) => b.type === "mill");
    expect(mill).toMatchObject({ status: "constructing", level: 0 });
    expect(started.resources.wood).toBe(BALANCE.house.startingResources.wood - BALANCE.buildings.mill.cost.wood);

    const events = await game.db.select().from(scheduledEvents).where(eq(scheduledEvents.worldId, game.worldId));
    expect(events).toHaveLength(1);
    expect(events[0]?.dueAt.getTime()).toBe(mill?.completesAt);

    game.clock.advance(BALANCE.buildings.mill.buildTimeMs - 1);
    expect((await getHouse()).buildings.find((b) => b.id === mill?.id)?.status).toBe("constructing");

    game.clock.advance(1);
    expect((await getHouse()).buildings.find((b) => b.id === mill?.id)).toMatchObject({ status: "active", level: 1 });
    const [done] = await game.db.select().from(scheduledEvents).where(eq(scheduledEvents.worldId, game.worldId));
    expect(done?.status).toBe("done");
  });

  it("rejects building on a plot of the wrong kind", async () => {
    const response = await me.request("POST", "/api/house/build", { plotId: await freeCityPlot(), type: "field" });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "wrong_plot_kind" });
  });

  it("rejects building on another house's plot", async () => {
    const other = await game.player();
    const response = await me.request("POST", "/api/house/build", { plotId: await freeCityPlot(other), type: "mill" });
    expect(response.json()).toEqual({ error: "plot_not_owned" });
  });

  it("rejects an invalid request", async () => {
    const response = await me.request("POST", "/api/house/build", { plotId: "nope", type: "castle" });
    expect(response.statusCode).toBe(400);
  });

  it("upgrades a building", async () => {
    const home = (await getHouse()).buildings[0];
    const response = await me.request("POST", `/api/house/buildings/${home?.id}/upgrade`);
    expect(response.statusCode).toBe(200);

    game.clock.advance(BALANCE.buildings.home.buildTimeMs * BALANCE.levels.timeGrowth);
    const after = await getHouse();
    expect(after.buildings[0]).toMatchObject({ level: 2, status: "active" });
    expect(after.residents).toBe(2 * BALANCE.buildings.home.residents);
  });
});
