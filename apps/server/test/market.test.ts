import { BALANCE } from "@hradby/rules";
import type { HouseView, MarketView, OrderPlacedView, TreasuryView } from "@hradby/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestGame, type TestGame, type TestPlayer } from "./fixtures.ts";

let game: TestGame;
let seller: TestPlayer;
let buyer: TestPlayer;

beforeEach(async () => {
  game = await createTestGame();
  seller = await game.player("Rod Prodejců");
  buyer = await game.player("Rod Kupců");
});

afterEach(async () => {
  await game.close();
});

const house = async (p: TestPlayer): Promise<HouseView> => (await p.request("GET", "/api/house")).json();

describe("market", () => {
  it("trades between two houses at the waiting order's price", async () => {
    const sell = await seller.request("POST", "/api/market/orders", { side: "sell", resource: "wood", price: 2, quantity: 50 });
    expect(sell.statusCode).toBe(200);
    expect((sell.json() as OrderPlacedView).filled).toBe(0);
    expect((sell.json() as OrderPlacedView).house.resources.wood).toBe(BALANCE.house.startingResources.wood - 50);

    const market: MarketView = (await buyer.request("GET", "/api/market")).json();
    expect(market.books.find((b) => b.resource === "wood")?.asks).toEqual([{ price: 2, quantity: 50, orders: 1 }]);

    // The buyer offers 3 but pays the seller's 2; the extra silver comes back.
    const buy = await buyer.request("POST", "/api/market/orders", { side: "buy", resource: "wood", price: 3, quantity: 30 });
    const placed: OrderPlacedView = buy.json();
    expect(placed.filled).toBe(30);
    expect(placed.order).toBeNull();
    expect(placed.house.resources.wood).toBe(BALANCE.house.startingResources.wood + 30);
    expect(placed.house.resources.silver).toBe(BALANCE.house.startingResources.silver - 60);

    expect((await house(seller)).resources.silver).toBe(BALANCE.house.startingResources.silver + 60);
    const after: MarketView = (await seller.request("GET", "/api/market")).json();
    const wood = after.books.find((b) => b.resource === "wood");
    expect(wood?.asks).toEqual([{ price: 2, quantity: 20, orders: 1 }]);
    expect(wood?.lastPrice).toBe(2);
    expect(after.myOrders).toHaveLength(1);

    expect(game.published.some((c) => c.city?.includes("market") && c.houses?.includes(seller.house.id))).toBe(true);
  });

  it("returns the locked goods when an order is cancelled", async () => {
    const sell = await seller.request("POST", "/api/market/orders", { side: "sell", resource: "stone", price: 5, quantity: 40 });
    const orderId = (sell.json() as OrderPlacedView).order?.id;
    const cancel = await seller.request("DELETE", `/api/market/orders/${orderId}`);
    expect(cancel.statusCode).toBe(200);
    expect((cancel.json() as HouseView).resources.stone).toBe(BALANCE.house.startingResources.stone);

    const again = await seller.request("DELETE", `/api/market/orders/${orderId}`);
    expect(again.json()).toEqual({ error: "order_not_found" });
  });

  it("does not let a house cancel someone else's order or overspend", async () => {
    const sell = await seller.request("POST", "/api/market/orders", { side: "sell", resource: "stone", price: 5, quantity: 10 });
    const orderId = (sell.json() as OrderPlacedView).order?.id;
    expect((await buyer.request("DELETE", `/api/market/orders/${orderId}`)).json()).toEqual({ error: "order_not_found" });

    const tooMuch = await buyer.request("POST", "/api/market/orders", {
      side: "buy",
      resource: "grain",
      price: 1000,
      quantity: 1000,
    });
    expect(tooMuch.json()).toEqual({ error: "not_enough_resources" });
    expect((await buyer.request("POST", "/api/market/orders", { side: "buy", resource: "silver", price: 1, quantity: 1 })).statusCode).toBe(400);
  });
});

describe("treasury", () => {
  it("collects tax from every house's production", async () => {
    const before: TreasuryView = (await seller.request("GET", "/api/treasury")).json();
    expect(before.taxRate).toBe(BALANCE.treasury.defaultTaxRate);
    expect(before.resources.wood).toBe(0);

    // Build a sawmill on a rural plot and let it run.
    const city = (await seller.request("GET", "/api/city")).json() as { plots: { id: string; kind: string; ownerHouseId: string }[] };
    const rural = city.plots.find((p) => p.ownerHouseId === seller.house.id && p.kind === "rural");
    expect((await seller.request("POST", "/api/house/build", { plotId: rural?.id, type: "sawmill" })).statusCode).toBe(200);
    game.clock.advance(BALANCE.buildings.sawmill.buildTimeMs + BALANCE.time.HOUR_MS);

    const after: TreasuryView = (await buyer.request("GET", "/api/treasury")).json();
    const taxPerHour = BALANCE.buildings.sawmill.outputs.wood * BALANCE.treasury.defaultTaxRate;
    expect(after.rates.wood).toBeCloseTo(taxPerHour);
    expect(after.resources.wood).toBeCloseTo(taxPerHour);

    // Tax is moved into the stored treasury when the house is saved; the total stays the same.
    await seller.request("POST", "/api/market/orders", { side: "sell", resource: "grain", price: 9, quantity: 1 });
    const stored: TreasuryView = (await buyer.request("GET", "/api/treasury")).json();
    expect(stored.resources.wood).toBeCloseTo(taxPerHour);
  });
});
