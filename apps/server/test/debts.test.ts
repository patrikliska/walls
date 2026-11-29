import { BALANCE, withResources } from "@hradby/rules";
import type { CityView, HouseView, LoansView } from "@hradby/shared";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { houses } from "../src/db/schema.ts";
import { createTestGame, type TestGame, type TestPlayer } from "./fixtures.ts";

const DAY = BALANCE.time.DAY_MS;

let game: TestGame;
let a: TestPlayer;
let b: TestPlayer;

beforeEach(async () => {
  game = await createTestGame();
  a = await game.player("Rod Dlužníků");
  b = await game.player("Rod Věřitelů");
});

afterEach(async () => {
  await game.close();
});

const get = async <T>(p: TestPlayer, url: string): Promise<T> => (await p.request("GET", url)).json();
const loans = (p: TestPlayer) => get<LoansView>(p, "/api/loans");
const house = (p: TestPlayer) => get<HouseView>(p, "/api/house");
const city = (p: TestPlayer) => get<CityView>(p, "/api/city");

async function setSilver(p: TestPlayer, silver: number) {
  const [row] = await game.db.select().from(houses).where(eq(houses.id, p.house.id));
  await game.db
    .update(houses)
    .set({ resources: { ...withResources(row?.resources ?? {}), silver }, settledAt: new Date(game.clock.now()) })
    .where(eq(houses.id, p.house.id));
}

/** The borrower's plot with its home on it, and a rural plot of its own. */
async function plotsOf(p: TestPlayer) {
  const view = await city(p);
  const mine = view.plots.filter((x) => x.ownerHouseId === p.house.id);
  const homePlot = view.buildings.find((x) => x.ownerHouseId === p.house.id && x.type === "home")?.plotId;
  const rural = mine.find((x) => x.kind === "rural")?.id;
  if (!homePlot || !rural) throw new Error("Starting plots missing");
  return { homePlot, rural, all: mine.map((x) => x.id) };
}

async function ask(p: TestPlayer, plotIds: string[], terms = { amount: 300, repay: 360, termDays: 2 }) {
  const response = await p.request("POST", "/api/loans", { ...terms, plotIds });
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  return response.json().id as string;
}

describe("asking for a loan", () => {
  it("lists the request with its pledge and keeps the pledge from being pledged twice", async () => {
    const { homePlot } = await plotsOf(a);
    const id = await ask(a, [homePlot]);
    const view = await loans(b);
    expect(view.requests).toHaveLength(1);
    expect(view.requests[0]).toMatchObject({
      id,
      borrower: { id: a.house.id },
      lender: null,
      amount: 300,
      repay: 360,
      termDays: 2,
      status: "open",
    });
    expect(view.requests[0]?.collateral[0]).toMatchObject({ plotId: homePlot, building: { type: "home", level: 1 } });
    expect(view.requests[0]?.value).toBeGreaterThan(0);
    expect((await loans(a)).pledgedPlotIds).toEqual([homePlot]);

    const again = await a.request("POST", "/api/loans", { amount: 10, repay: 10, termDays: 1, plotIds: [homePlot] });
    expect(again.json()).toEqual({ error: "plot_pledged" });
  });

  it("refuses plots of other houses and terms out of bounds", async () => {
    const { rural } = await plotsOf(b);
    const foreign = await a.request("POST", "/api/loans", { amount: 10, repay: 12, termDays: 1, plotIds: [rural] });
    expect(foreign.json()).toEqual({ error: "plot_not_owned" });
    const mine = await plotsOf(a);
    const cheap = await a.request("POST", "/api/loans", { amount: 100, repay: 50, termDays: 1, plotIds: [mine.rural] });
    expect(cheap.json()).toEqual({ error: "invalid_loan" });
    const long = await a.request("POST", "/api/loans", { amount: 100, repay: 120, termDays: 99, plotIds: [mine.rural] });
    expect(long.statusCode).toBe(400);
  });

  it("can be withdrawn while nobody has lent", async () => {
    const { rural } = await plotsOf(a);
    const id = await ask(a, [rural]);
    expect((await b.request("POST", `/api/loans/${id}/withdraw`)).json()).toEqual({ error: "not_found" });
    expect((await a.request("POST", `/api/loans/${id}/withdraw`)).statusCode).toBe(200);
    expect((await loans(a)).requests).toEqual([]);
    expect((await b.request("POST", `/api/loans/${id}/fund`)).json()).toEqual({ error: "loan_closed" });
  });
});

describe("lending and paying back", () => {
  it("pays the sum out and lets the borrower pay back early", async () => {
    const { rural } = await plotsOf(a);
    const id = await ask(a, [rural]);
    expect((await a.request("POST", `/api/loans/${id}/fund`)).json()).toEqual({ error: "own_loan" });
    await setSilver(b, 1000);
    await setSilver(a, 0);
    const funded = await b.request("POST", `/api/loans/${id}/fund`);
    expect(funded.statusCode).toBe(200);
    expect(funded.json().dueAt).toBe(game.clock.now() + 2 * DAY);
    expect((await house(a)).resources.silver).toBeCloseTo(300);
    expect((await house(b)).resources.silver).toBeCloseTo(700);
    const running = await loans(b);
    expect(running.requests).toEqual([]);
    expect(running.mine[0]).toMatchObject({ id, status: "active", lender: { id: b.house.id } });

    // 300 is not enough to pay back 360.
    expect((await a.request("POST", `/api/loans/${id}/repay`)).json()).toEqual({ error: "not_enough_resources" });
    await setSilver(a, 400);
    expect((await a.request("POST", `/api/loans/${id}/repay`)).statusCode).toBe(200);
    expect((await house(a)).resources.silver).toBeCloseTo(40);
    expect((await house(b)).resources.silver).toBeCloseTo(1060);
    const after = await loans(a);
    expect(after.mine).toEqual([]);
    expect(after.recent[0]).toMatchObject({ id, status: "repaid" });
    expect(after.pledgedPlotIds).toEqual([]);
  });

  it("refuses a lender without the silver", async () => {
    const { rural } = await plotsOf(a);
    const id = await ask(a, [rural], { amount: 5000, repay: 6000, termDays: 1 });
    expect((await b.request("POST", `/api/loans/${id}/fund`)).json()).toEqual({ error: "not_enough_resources" });
  });

  it("takes the repayment at the end of the term when the borrower has it", async () => {
    const { rural } = await plotsOf(a);
    const id = await ask(a, [rural]);
    await setSilver(b, 1000);
    await b.request("POST", `/api/loans/${id}/fund`);
    await setSilver(a, 500);
    game.clock.advance(2 * DAY);
    await game.catchUp();
    expect((await loans(a)).recent[0]).toMatchObject({ id, status: "repaid" });
    expect((await house(b)).resources.silver).toBeCloseTo(1060, 0);
    expect((await city(a)).plots.find((p) => p.id === rural)?.ownerHouseId).toBe(a.house.id);
  });

  it("gives the lender the pledged plots and their buildings when the borrower defaults", async () => {
    const { homePlot } = await plotsOf(a);
    const homeId = (await house(a)).buildings.find((x) => x.type === "home")?.id;
    const id = await ask(a, [homePlot]);
    await setSilver(b, 1000);
    await b.request("POST", `/api/loans/${id}/fund`);
    // Just before the term ends the borrower starts upgrading the pledged home, and has spent its silver.
    game.clock.advance(2 * DAY - BALANCE.time.MINUTE_MS);
    const upgrade = await a.request("POST", `/api/house/buildings/${homeId}/upgrade`);
    expect(upgrade.statusCode, JSON.stringify(upgrade.json())).toBe(200);
    await setSilver(a, 10);

    game.clock.advance(BALANCE.time.MINUTE_MS);
    await game.catchUp();
    expect((await house(b)).buildings.find((x) => x.id === homeId)?.status).toBe("upgrading");
    game.clock.advance(DAY);
    await game.catchUp();
    expect((await loans(b)).recent[0]).toMatchObject({ id, status: "defaulted" });
    const view = await city(b);
    expect(view.plots.find((p) => p.id === homePlot)?.ownerHouseId).toBe(b.house.id);
    expect(view.buildings.find((x) => x.id === homeId)?.ownerHouseId).toBe(b.house.id);
    expect((await house(a)).buildings.some((x) => x.id === homeId)).toBe(false);
    expect((await house(a)).resources.silver).toBeCloseTo(10, 0);
    // The upgrade the borrower paid for finished for the lender.
    const taken = (await house(b)).buildings.find((x) => x.id === homeId);
    expect(taken).toMatchObject({ type: "home", level: 2, status: "active" });
  });
});
