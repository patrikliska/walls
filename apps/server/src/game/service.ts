import { randomUUID } from "node:crypto";
import {
  BALANCE,
  RESOURCE_IDS,
  cancelOrder,
  isCamp,
  completeConstruction,
  computeFlows,
  emptyResources,
  generateCityLayout,
  matchOrder,
  nextFlowChange,
  npcLevel,
  placeOrder,
  settle,
  settleBuyer,
  settleSeller,
  startConstruction,
  startUpgrade,
  storageCapacity,
  totalResidents,
  withResources,
  type BuildingType,
  type CouncilError,
  type DistrictIndex,
  type ExileError,
  type LoanError,
  type HouseState,
  type MarketOrder,
  type ResourceId,
  type RuleError,
  type RuleResult,
} from "@hradby/rules";
import type {
  CityView,
  HouseView,
  InfluenceError,
  MarketView,
  OrderPlacedView,
  OrderRequest,
  OrderView,
  PriceLevel,
  TreasuryView,
} from "@hradby/shared";
import { and, desc, eq, isNull, ne } from "drizzle-orm";
import type { Clock } from "../clock.ts";
import type { Db, Tx } from "../db/client.ts";
import { buildings, cities, houses, marketOrders, npcHouses, plots, trades } from "../db/schema.ts";
import { scheduleEvent, type EventHandlers } from "../events/queue.ts";
import type { Change } from "../live/hub.ts";
import { isUnderSiege } from "./war.ts";
import {
  loadCityHouses,
  loadHouse,
  loadHousesLocked,
  lockCity,
  saveHouse,
  toBuildingState,
  type HouseRow,
  type LoadedHouse,
} from "./repository.ts";

export const CONSTRUCTION_COMPLETE = "construction_complete";
const RECENT_TRADES = 20;

interface ConstructionPayload {
  houseId: string;
  buildingId: string;
}

/** Loads a house under its city's lock (city first, see `lockCity`). */
export async function lockHouse(tx: Tx, houseId: string): Promise<LoadedHouse | null> {
  const [row] = await tx.select({ cityId: houses.cityId }).from(houses).where(eq(houses.id, houseId));
  if (!row) return null;
  await lockCity(tx, row.cityId);
  return loadHouse(tx, houseId, true);
}

export const gameEventHandlers: EventHandlers = {
  [CONSTRUCTION_COMPLETE]: async (tx, event) => {
    const { buildingId } = event.payload as unknown as ConstructionPayload;
    // The building's owner now: a forfeited pledge (M8) may have passed it to another house since it was started.
    const [building] = await tx.select({ houseId: buildings.houseId }).from(buildings).where(eq(buildings.id, buildingId));
    // A siege may have razed the building meanwhile, or its house was exiled and it was torn down.
    if (!building?.houseId) return;
    const houseId = building.houseId;
    const loaded = await lockHouse(tx, houseId);
    if (!loaded) throw new Error(`House ${houseId} not found`);
    const result = completeConstruction(loaded.state, buildingId, event.dueAt.getTime());
    // A siege may have razed the building meanwhile; then there is nothing to finish.
    if (!result.ok && result.error === "building_not_found") return;
    if (!result.ok) throw new Error(result.error);
    await saveHouse(tx, loaded.row, result.value);
    return { cityId: loaded.row.cityId, city: ["city", "treasury"], houses: [houseId] } satisfies Change;
  },
};

export function toHouseView(row: HouseRow, state: HouseState, now: number): HouseView {
  const settled = settle(state, now);
  const flows = computeFlows(settled, settled.resources);
  return {
    id: row.id,
    name: row.name,
    cityId: row.cityId,
    district: row.district as DistrictIndex,
    asOf: settled.settledAt,
    resources: settled.resources,
    rates: flows.rates,
    nextChangeAt: nextFlowChange(settled),
    capacity: storageCapacity(settled),
    residents: totalResidents(settled),
    workers: flows.workers,
    retinue: settled.retinue,
    away: settled.away,
    defense: { post: row.defensePost, sortie: row.sortie },
    fed: flows.fed,
    taxRate: settled.taxRate,
    tax: flows.tax,
    buildings: settled.buildings.map((b) => ({
      id: b.id,
      plotId: b.plotId,
      ownerHouseId: row.id,
      type: b.type,
      level: b.level,
      status: b.status,
      completesAt: b.completesAt,
    })),
    flows: flows.buildings,
  };
}

type OrderRow = typeof marketOrders.$inferSelect;

function toOrderView(row: OrderRow): OrderView {
  return {
    id: row.id,
    houseId: row.houseId,
    side: row.side,
    resource: row.resource,
    price: row.price,
    quantity: row.quantity,
    originalQuantity: row.originalQuantity,
    createdAt: row.createdAt.getTime(),
  };
}

function toMarketOrder(row: OrderRow): MarketOrder {
  return { ...toOrderView(row) };
}

export type ServiceError = RuleError | CouncilError | InfluenceError | LoanError | ExileError | "not_found";
export type ServiceResult<T> = { ok: true; value: T } | { ok: false; error: ServiceError };

export class GameService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    /** Told about every committed change so connected clients can refresh. */
    private readonly publish: (change: Change) => void = () => {},
    /** Told about every newly scheduled event so the scheduler can wake up in time. */
    private readonly onScheduled: (dueAt: number) => void = () => {},
  ) {}

  async getHouse(houseId: string): Promise<HouseView | null> {
    const loaded = await loadHouse(this.db, houseId);
    return loaded ? toHouseView(loaded.row, loaded.state, this.clock.now()) : null;
  }

  async getCity(cityId: string): Promise<CityView | null> {
    const [city] = await this.db.select().from(cities).where(eq(cities.id, cityId));
    if (!city) return null;
    const now = this.clock.now();
    const [plotRows, buildingRows, houseRows, underSiege, overlordRows, npcRows] = await Promise.all([
      this.db.select().from(plots).where(eq(plots.cityId, cityId)),
      this.db.select().from(buildings).where(eq(buildings.cityId, cityId)),
      this.db
        .select({ id: houses.id, name: houses.name, district: houses.district })
        .from(houses)
        .where(eq(houses.cityId, cityId))
        .orderBy(houses.createdAt),
      isUnderSiege(this.db, cityId),
      city.overlordCityId
        ? this.db.select({ id: cities.id, name: cities.name }).from(cities).where(eq(cities.id, city.overlordCityId))
        : Promise.resolve([]),
      this.db
        .select()
        .from(npcHouses)
        .where(and(eq(npcHouses.cityId, cityId), isNull(npcHouses.takenByHouseId)))
        .orderBy(npcHouses.district),
    ]);
    const npcAge = new Map(npcRows.map((n) => [n.id, now - n.createdAt.getTime()]));
    return {
      id: city.id,
      name: city.name,
      state: underSiege ? "siege" : "peace",
      layout: generateCityLayout(),
      plots: plotRows.map((p) => ({
        id: p.id,
        x: p.x,
        y: p.y,
        kind: p.kind,
        district: p.district as DistrictIndex,
        ownerHouseId: p.ownerHouseId,
        npcHouseId: p.npcHouseId,
      })),
      buildings: buildingRows.map((row) => {
        const { order: _order, ...building } = toBuildingState(row);
        // NPC buildings grow with the NPC house's age (their stored level is where they started).
        const level = row.npcHouseId ? npcLevel(row.level, npcAge.get(row.npcHouseId) ?? 0) : building.level;
        return { ...building, level, ownerHouseId: row.houseId, npcHouseId: row.npcHouseId };
      }),
      houses: houseRows.map((h) => ({ ...h, district: h.district as DistrictIndex })),
      npcs: npcRows.map((n) => ({ id: n.id, name: n.name, district: n.district as DistrictIndex })),
      fortifications: { walls: city.wallsLevel, gates: city.gateLevels, work: city.fortificationWork ?? null },
      overlord: overlordRows[0] ?? null,
      camp: isCamp(city.wallsLevel)
        ? { from: await this.cityName(city.campOfCityId), housesToGrow: BALANCE.camp.housesToGrow }
        : null,
    };
  }

  private async cityName(cityId: string | null): Promise<{ id: string; name: string } | null> {
    if (!cityId) return null;
    const [row] = await this.db.select({ id: cities.id, name: cities.name }).from(cities).where(eq(cities.id, cityId));
    return row ?? null;
  }

  /** The treasury as stored plus the tax every house owes up to now (computed lazily). */
  async getTreasury(cityId: string): Promise<TreasuryView | null> {
    const [city] = await this.db.select().from(cities).where(eq(cities.id, cityId));
    if (!city) return null;
    const now = this.clock.now();
    const resources = withResources(city.treasury);
    const rates = emptyResources();
    for (const { state } of await loadCityHouses(this.db, city)) {
      const settled = settle(state, now);
      const { tax } = computeFlows(settled, settled.resources);
      for (const r of RESOURCE_IDS) {
        resources[r] += settled.taxOwed[r];
        rates[r] += tax[r];
      }
    }
    return { cityId, asOf: now, taxRate: city.taxRate, resources, rates };
  }

  async getMarket(cityId: string, houseId: string): Promise<MarketView> {
    const [open, recent] = await Promise.all([
      this.db
        .select()
        .from(marketOrders)
        .where(and(eq(marketOrders.cityId, cityId), eq(marketOrders.status, "open"))),
      this.db
        .select()
        .from(trades)
        .where(eq(trades.cityId, cityId))
        .orderBy(desc(trades.createdAt))
        .limit(RECENT_TRADES),
    ]);

    const levels = (orders: OrderRow[], descending: boolean): PriceLevel[] => {
      const byPrice = new Map<number, PriceLevel>();
      for (const o of orders) {
        const level = byPrice.get(o.price) ?? { price: o.price, quantity: 0, orders: 0 };
        level.quantity += o.quantity;
        level.orders += 1;
        byPrice.set(o.price, level);
      }
      return [...byPrice.values()].toSorted((a, b) => (descending ? b.price - a.price : a.price - b.price));
    };

    const resources = [...new Set([...open.map((o) => o.resource), ...recent.map((t) => t.resource)])] as ResourceId[];
    return {
      cityId,
      books: resources.map((resource) => ({
        resource,
        bids: levels(open.filter((o) => o.resource === resource && o.side === "buy"), true),
        asks: levels(open.filter((o) => o.resource === resource && o.side === "sell"), false),
        lastPrice: recent.find((t) => t.resource === resource)?.price ?? null,
      })),
      myOrders: open
        .filter((o) => o.houseId === houseId)
        .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map(toOrderView),
      recentTrades: recent.map((t) => ({
        resource: t.resource,
        price: t.price,
        quantity: t.quantity,
        at: t.createdAt.getTime(),
      })),
    };
  }

  build(houseId: string, plotId: string, type: BuildingType): Promise<ServiceResult<HouseView>> {
    return this.construct(houseId, async (tx, state, now) => {
      const [plot] = await tx.select().from(plots).where(eq(plots.id, plotId));
      if (!plot) return { ok: false, error: "not_found" };
      return startConstruction(
        state,
        {
          plot: { id: plot.id, kind: plot.kind, ownedByHouse: plot.ownerHouseId === houseId },
          type,
          buildingId: randomUUID(),
        },
        now,
      );
    });
  }

  upgrade(houseId: string, buildingId: string): Promise<ServiceResult<HouseView>> {
    return this.construct(houseId, async (_tx, state, now) => startUpgrade(state, buildingId, now));
  }

  /** Runs a construction-starting action under the city lock and schedules its completion. */
  private async construct(
    houseId: string,
    action: (
      tx: Tx,
      state: HouseState,
      now: number,
    ) => Promise<
      RuleResult<{ house: HouseState; building: { id: string; completesAt: number | null } }> | { ok: false; error: "not_found" }
    >,
  ): Promise<ServiceResult<HouseView>> {
    const now = this.clock.now();
    const outcome = await this.db.transaction(async (tx) => {
      const loaded = await lockHouse(tx, houseId);
      if (!loaded) return { ok: false as const, error: "not_found" as const };
      const result = await action(tx, loaded.state, now);
      if (!result.ok) return result;

      const { house, building } = result.value;
      await saveHouse(tx, loaded.row, house);
      if (building.completesAt !== null) {
        await scheduleEvent(tx, {
          worldId: loaded.row.worldId,
          type: CONSTRUCTION_COMPLETE,
          dueAt: building.completesAt,
          payload: { houseId, buildingId: building.id } satisfies ConstructionPayload,
        });
      }
      return { ok: true as const, value: { view: toHouseView(loaded.row, house, now), dueAt: building.completesAt, cityId: loaded.row.cityId } };
    });

    if (!outcome.ok) return outcome;
    if (outcome.value.dueAt !== null) this.onScheduled(outcome.value.dueAt);
    this.publish({ cityId: outcome.value.cityId, city: ["city"], houses: [houseId] });
    return { ok: true, value: outcome.value.view };
  }

  /** Posts an order, trades it against the book right away and leaves any rest in the book. */
  async placeOrder(houseId: string, input: OrderRequest): Promise<ServiceResult<OrderPlacedView>> {
    const now = this.clock.now();
    const outcome = await this.db.transaction(async (tx) => {
      const self = await lockHouse(tx, houseId);
      if (!self) return { ok: false as const, error: "not_found" as const };
      const { cityId, worldId } = self.row;

      const mine = await tx
        .select({ id: marketOrders.id })
        .from(marketOrders)
        .where(and(eq(marketOrders.houseId, houseId), eq(marketOrders.status, "open")));
      const placed = placeOrder(self.state, input, mine.length, now);
      if (!placed.ok) return placed;

      const incoming: MarketOrder = { id: randomUUID(), houseId, createdAt: now, ...input };
      const book = await tx
        .select()
        .from(marketOrders)
        .where(
          and(
            eq(marketOrders.cityId, cityId),
            eq(marketOrders.resource, input.resource),
            eq(marketOrders.status, "open"),
            ne(marketOrders.side, input.side),
          ),
        );
      const { trades: matched, remaining } = matchOrder(incoming, book.map(toMarketOrder));

      // Counterparties, locked after the city and the incoming house.
      const others = await loadHousesLocked(
        tx,
        matched.map((t) => (input.side === "buy" ? t.sellerHouseId : t.buyerHouseId)).filter((id) => id !== houseId),
      );
      const states = new Map<string, HouseState>([[houseId, placed.value]]);
      for (const [id, loaded] of others) states.set(id, loaded.state);
      const bookById = new Map(book.map((o) => [o.id, o]));

      for (const trade of matched) {
        const buyOrder = trade.buyOrderId === incoming.id ? incoming : bookById.get(trade.buyOrderId);
        const buyer = states.get(trade.buyerHouseId);
        const seller = states.get(trade.sellerHouseId);
        if (!buyOrder || !buyer || !seller) throw new Error("Trade refers to an unknown order or house");
        states.set(trade.buyerHouseId, settleBuyer(buyer, trade, buyOrder.price, now));
        states.set(trade.sellerHouseId, settleSeller(states.get(trade.sellerHouseId) ?? seller, trade, now));

        const restingId = input.side === "buy" ? trade.sellOrderId : trade.buyOrderId;
        const resting = bookById.get(restingId);
        if (!resting) throw new Error("Resting order missing");
        resting.quantity -= trade.quantity;
        await tx
          .update(marketOrders)
          .set(
            resting.quantity === 0
              ? { quantity: 0, status: "filled", closedAt: new Date(now) }
              : { quantity: resting.quantity },
          )
          .where(eq(marketOrders.id, restingId));
        await tx.insert(trades).values({ worldId, cityId, ...trade, createdAt: new Date(now) });
      }

      const [inserted] = await tx
        .insert(marketOrders)
        .values({
          id: incoming.id,
          worldId,
          cityId,
          houseId,
          side: input.side,
          resource: input.resource,
          price: input.price,
          quantity: remaining,
          originalQuantity: input.quantity,
          status: remaining === 0 ? "filled" : "open",
          closedAt: remaining === 0 ? new Date(now) : null,
          createdAt: new Date(now),
        })
        .returning();
      if (!inserted) throw new Error("Order insert returned nothing");

      await saveHouse(tx, self.row, states.get(houseId) ?? placed.value);
      for (const [id, loaded] of others) {
        const state = states.get(id);
        if (state) await saveHouse(tx, loaded.row, state);
      }

      const view: OrderPlacedView = {
        house: toHouseView(self.row, states.get(houseId) ?? placed.value, now),
        filled: input.quantity - remaining,
        order: remaining > 0 ? toOrderView(inserted) : null,
      };
      return { ok: true as const, value: { view, cityId, touched: [houseId, ...others.keys()] } };
    });

    if (!outcome.ok) return outcome;
    this.publish({ cityId: outcome.value.cityId, city: ["market"], houses: outcome.value.touched });
    return { ok: true, value: outcome.value.view };
  }

  async cancelOrder(houseId: string, orderId: string): Promise<ServiceResult<HouseView>> {
    const now = this.clock.now();
    const outcome = await this.db.transaction(async (tx) => {
      const self = await lockHouse(tx, houseId);
      if (!self) return { ok: false as const, error: "not_found" as const };
      const [order] = await tx
        .select()
        .from(marketOrders)
        .where(and(eq(marketOrders.id, orderId), eq(marketOrders.houseId, houseId), eq(marketOrders.status, "open")));
      if (!order) return { ok: false as const, error: "order_not_found" as const };

      const state = cancelOrder(self.state, toMarketOrder(order), now);
      await tx.update(marketOrders).set({ status: "cancelled", closedAt: new Date(now) }).where(eq(marketOrders.id, orderId));
      await saveHouse(tx, self.row, state);
      return { ok: true as const, value: { view: toHouseView(self.row, state, now), cityId: self.row.cityId } };
    });

    if (!outcome.ok) return outcome;
    this.publish({ cityId: outcome.value.cityId, city: ["market"], houses: [houseId] });
    return { ok: true, value: outcome.value.view };
  }
}
