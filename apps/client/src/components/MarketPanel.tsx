import { BALANCE, type OrderSide, type TradableResource } from "@hradby/rules";
import type { HouseView } from "@hradby/shared";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { formatAmount } from "../format.ts";
import { t } from "../i18n/index.ts";
import { marketAtom } from "../state.ts";
import { useActions } from "../useGame.ts";
import { Button, Card, Field } from "./ui.tsx";

const TRADABLE: readonly TradableResource[] = BALANCE.market.tradableResources;

function OrderForm({ resource, house }: { resource: TradableResource; house: HouseView }) {
  const { placeOrder, pending } = useActions();
  const [side, setSide] = useState<OrderSide>("buy");
  const [quantity, setQuantity] = useState("10");
  const [price, setPrice] = useState("1");
  const [result, setResult] = useState<string | null>(null);

  const q = Number(quantity);
  const p = Number(price);
  const valid = Number.isInteger(q) && q > 0 && Number.isInteger(p) && p >= BALANCE.market.minPrice;

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setResult(null);
        const placed = await placeOrder({ side, resource, quantity: q, price: p });
        if (placed) setResult(placed.filled > 0 ? t("market.filled", { filled: placed.filled }) : t("market.placed"));
      }}
    >
      <div className="grid grid-cols-2 gap-2" role="group">
        {(["buy", "sell"] as const).map((s) => (
          <Button key={s} variant={side === s ? "primary" : "secondary"} aria-pressed={side === s} onClick={() => setSide(s)}>
            {t(`market.${s}`)}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field
          label={t("market.quantity")}
          name="quantity"
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          required
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
        <Field
          label={t("market.price")}
          name="price"
          type="number"
          inputMode="numeric"
          min={BALANCE.market.minPrice}
          step={1}
          required
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
      </div>
      {valid && (
        <p className="text-sm text-text-muted">
          {t("market.total", { silver: formatAmount(q * p) })} ·{" "}
          {side === "buy"
            ? `${t("resource.silver")} ${formatAmount(house.resources.silver)}`
            : `${t(`resource.${resource}`)} ${formatAmount(house.resources[resource])}`}
        </p>
      )}
      <Button type="submit" disabled={pending || !valid}>
        {t(`market.submit.${side}`)}
      </Button>
      {result && (
        <p role="status" className="text-sm">
          {result}
        </p>
      )}
      <p className="text-xs text-text-muted">{t("market.hint")}</p>
    </form>
  );
}

export function MarketPanel({ house }: { house: HouseView }) {
  const market = useAtomValue(marketAtom);
  const { cancelOrder, pending } = useActions();
  const [resource, setResource] = useState<TradableResource>("grain");
  const book = market?.books.find((b) => b.resource === resource);

  return (
    <Card>
      <h2 className="text-lg font-semibold">{t("market.title")}</h2>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">{t("market.resource")}</span>
        <select
          className="min-h-control rounded-md border-[1.5px] border-border bg-paper px-3"
          value={resource}
          onChange={(e) => setResource(e.target.value as TradableResource)}
        >
          {TRADABLE.map((r) => (
            <option key={r} value={r}>
              {t(`resource.${r}`)}
            </option>
          ))}
        </select>
      </label>

      <div className="grid grid-cols-2 gap-3 text-sm">
        {(["asks", "bids"] as const).map((side) => (
          <div key={side}>
            <h3 className="font-semibold">{t(`market.${side}`)}</h3>
            {book && book[side].length > 0 ? (
              <ul className="tabular-nums">
                {book[side].slice(0, 6).map((level) => (
                  <li key={level.price}>{t("market.level", { quantity: formatAmount(level.quantity), price: level.price })}</li>
                ))}
              </ul>
            ) : (
              <p className="text-text-muted">{t("market.empty")}</p>
            )}
          </div>
        ))}
      </div>
      <p className="text-sm text-text-muted">
        {book?.lastPrice != null ? t("market.lastPrice", { price: book.lastPrice }) : t("market.noTrades")}
      </p>

      <OrderForm key={resource} resource={resource} house={house} />

      <h3 className="text-sm font-semibold">{t("market.myOrders")}</h3>
      {market && market.myOrders.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {market.myOrders.map((order) => (
            <li key={order.id} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-1">
              <span className="text-sm">
                {t(`market.order.${order.side}`, {
                  quantity: formatAmount(order.quantity),
                  resource: t(`resource.${order.resource}`).toLowerCase(),
                  price: order.price,
                })}
              </span>
              <Button variant="secondary" disabled={pending} onClick={() => void cancelOrder(order.id)}>
                {t("market.cancel")}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-text-muted">{t("market.noOrders")}</p>
      )}
    </Card>
  );
}
