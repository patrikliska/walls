import { BALANCE, type ResourceAmounts, type ResourceId } from "./balance.ts";
import { settle } from "./economy.ts";
import { credit, debit, has, type HouseState, type RuleError, type RuleResult } from "./house.ts";

export type OrderSide = "buy" | "sell";

export interface OrderInput {
  side: OrderSide;
  resource: ResourceId;
  /** Whole silver per unit. */
  price: number;
  quantity: number;
}

export interface MarketOrder extends OrderInput {
  id: string;
  houseId: string;
  createdAt: number;
}

export interface Trade {
  buyOrderId: string;
  sellOrderId: string;
  buyerHouseId: string;
  sellerHouseId: string;
  resource: ResourceId;
  /** The price of the order that was already waiting in the book. */
  price: number;
  quantity: number;
}

export function validateOrder(input: OrderInput, openOrders: number): RuleError | null {
  const { market } = BALANCE;
  if (!(market.tradableResources as readonly ResourceId[]).includes(input.resource)) return "not_tradable";
  if (!Number.isInteger(input.price) || input.price < market.minPrice || input.price > market.maxPrice) {
    return "invalid_price";
  }
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > market.maxQuantity) {
    return "invalid_quantity";
  }
  if (openOrders >= market.maxOpenOrdersPerHouse) return "too_many_orders";
  return null;
}

/** What an order locks away until it is filled or cancelled: goods to sell, or silver to pay with. */
export function orderEscrow(order: Pick<OrderInput, "side" | "resource" | "price">, quantity: number): ResourceAmounts {
  return order.side === "sell" ? { [order.resource]: quantity } : { silver: order.price * quantity };
}

/** Settles the house and takes the order's escrow from it. */
export function placeOrder(house: HouseState, input: OrderInput, openOrders: number, now: number): RuleResult<HouseState> {
  const error = validateOrder(input, openOrders);
  if (error) return { ok: false, error };
  const settled = settle(house, now);
  const escrow = orderEscrow(input, input.quantity);
  if (!has(settled, escrow)) return { ok: false, error: "not_enough_resources" };
  return { ok: true, value: debit(settled, escrow) };
}

/** Returns the escrow of the unfilled rest of a cancelled order. */
export function cancelOrder(house: HouseState, order: MarketOrder, now: number): HouseState {
  return credit(settle(house, now), orderEscrow(order, order.quantity));
}

/**
 * Matches an incoming order against the book of the same city: best price first, then oldest.
 * Orders of the same house never match each other. Trades happen at the waiting order's price.
 */
export function matchOrder(incoming: MarketOrder, book: readonly MarketOrder[]): { trades: Trade[]; remaining: number } {
  const buying = incoming.side === "buy";
  const candidates = book
    .filter(
      (o) =>
        o.side !== incoming.side &&
        o.resource === incoming.resource &&
        o.houseId !== incoming.houseId &&
        o.quantity > 0 &&
        (buying ? o.price <= incoming.price : o.price >= incoming.price),
    )
    .toSorted(
      (a, b) => (buying ? a.price - b.price : b.price - a.price) || a.createdAt - b.createdAt || a.id.localeCompare(b.id),
    );

  const trades: Trade[] = [];
  let remaining = incoming.quantity;
  for (const resting of candidates) {
    if (remaining === 0) break;
    const quantity = Math.min(remaining, resting.quantity);
    remaining -= quantity;
    const [buy, sell] = buying ? [incoming, resting] : [resting, incoming];
    trades.push({
      buyOrderId: buy.id,
      sellOrderId: sell.id,
      buyerHouseId: buy.houseId,
      sellerHouseId: sell.houseId,
      resource: incoming.resource,
      price: resting.price,
      quantity,
    });
  }
  return { trades, remaining };
}

/**
 * Gives the buyer the goods and returns the silver it locked above the trade price.
 * `limitPrice` is the price of the buyer's own order.
 */
export function settleBuyer(house: HouseState, trade: Trade, limitPrice: number, now: number): HouseState {
  const refund = (limitPrice - trade.price) * trade.quantity;
  return credit(settle(house, now), { [trade.resource]: trade.quantity, silver: refund });
}

export function settleSeller(house: HouseState, trade: Trade, now: number): HouseState {
  return credit(settle(house, now), { silver: trade.price * trade.quantity });
}
