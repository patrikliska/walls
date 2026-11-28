import { describe, expect, it } from "vitest";
import {
  BALANCE,
  cancelOrder,
  matchOrder,
  placeOrder,
  settleBuyer,
  settleSeller,
  validateOrder,
  type MarketOrder,
} from "../src/index.ts";
import { house } from "./helpers.ts";

function order(partial: Partial<MarketOrder> & Pick<MarketOrder, "side" | "price" | "quantity">): MarketOrder {
  return { id: `o${partial.price}-${partial.createdAt ?? 0}`, houseId: "seller", resource: "grain", createdAt: 0, ...partial };
}

describe("validateOrder", () => {
  it.each([
    [{ side: "buy", resource: "silver", price: 1, quantity: 1 }, "not_tradable"],
    [{ side: "buy", resource: "grain", price: 0, quantity: 1 }, "invalid_price"],
    [{ side: "buy", resource: "grain", price: 1.5, quantity: 1 }, "invalid_price"],
    [{ side: "sell", resource: "grain", price: 2, quantity: 0 }, "invalid_quantity"],
  ] as const)("rejects %o", (input, error) => {
    expect(validateOrder(input, 0)).toBe(error);
  });

  it("limits open orders per house", () => {
    const input = { side: "buy", resource: "grain", price: 1, quantity: 1 } as const;
    expect(validateOrder(input, BALANCE.market.maxOpenOrdersPerHouse)).toBe("too_many_orders");
  });
});

describe("placeOrder and cancelOrder", () => {
  it("locks goods for a sell order and silver for a buy order, and returns them on cancel", () => {
    const h = house([], { grain: 50, silver: 100 });
    const sell = placeOrder(h, { side: "sell", resource: "grain", price: 3, quantity: 20 }, 0, 0);
    const buy = placeOrder(h, { side: "buy", resource: "wood", price: 4, quantity: 10 }, 0, 0);
    if (!sell.ok || !buy.ok) throw new Error("expected ok");
    expect(sell.value.resources.grain).toBe(30);
    expect(buy.value.resources.silver).toBe(60);

    const cancelled = cancelOrder(sell.value, order({ side: "sell", price: 3, quantity: 5 }), 0);
    expect(cancelled.resources.grain).toBe(35);
  });

  it("refuses an order the house cannot cover", () => {
    const h = house([], { silver: 10 });
    expect(placeOrder(h, { side: "buy", resource: "grain", price: 3, quantity: 4 }, 0, 0)).toEqual({
      ok: false,
      error: "not_enough_resources",
    });
  });
});

describe("matchOrder", () => {
  const book = [
    order({ side: "sell", price: 5, quantity: 10, createdAt: 1 }),
    order({ side: "sell", price: 3, quantity: 4, createdAt: 2 }),
    order({ side: "sell", price: 3, quantity: 4, createdAt: 1, id: "older" }),
    order({ side: "sell", price: 2, quantity: 9, houseId: "buyer" }),
    order({ side: "buy", price: 9, quantity: 9, houseId: "other" }),
  ];

  it("fills from the cheapest and oldest sell orders at their prices, skipping own orders", () => {
    const incoming = order({ id: "in", side: "buy", price: 4, quantity: 6, houseId: "buyer" });
    const { trades, remaining } = matchOrder(incoming, book);
    expect(trades.map((t) => [t.sellOrderId, t.price, t.quantity])).toEqual([
      ["older", 3, 4],
      ["o3-2", 3, 2],
    ]);
    expect(remaining).toBe(0);
  });

  it("leaves the rest when prices do not cross", () => {
    const incoming = order({ id: "in", side: "buy", price: 2, quantity: 5, houseId: "buyer" });
    expect(matchOrder(incoming, book)).toEqual({ trades: [], remaining: 5 });
  });

  it("sells to the highest bid", () => {
    const incoming = order({ id: "in", side: "sell", price: 7, quantity: 20, houseId: "seller" });
    const { trades, remaining } = matchOrder(incoming, book);
    expect(trades).toEqual([
      expect.objectContaining({ buyOrderId: "o9-0", buyerHouseId: "other", price: 9, quantity: 9 }),
    ]);
    expect(remaining).toBe(11);
  });
});

describe("settling trades", () => {
  const trade = {
    buyOrderId: "b",
    sellOrderId: "s",
    buyerHouseId: "buyer",
    sellerHouseId: "seller",
    resource: "grain" as const,
    price: 3,
    quantity: 10,
  };

  it("gives the buyer goods and refunds silver locked above the trade price", () => {
    const after = settleBuyer(house([], { silver: 0 }), trade, 5, 0);
    expect(after.resources.grain).toBe(10);
    expect(after.resources.silver).toBe(20);
  });

  it("pays the seller", () => {
    expect(settleSeller(house([], {}), trade, 0).resources.silver).toBe(30);
  });

  it("loses goods that do not fit into storage", () => {
    const after = settleBuyer(house([], { grain: BALANCE.economy.baseStorage - 4 }), trade, 3, 0);
    expect(after.resources.grain).toBe(BALANCE.economy.baseStorage);
  });
});
