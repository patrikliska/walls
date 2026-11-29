/**
 * Influence, shares and the lord (M7): what a player does with them. Every action locks the city first, then the
 * houses it touches in id order (see `lockCity`), settles them up to now (their dividends change), and saves them.
 */
import {
  BALANCE,
  buyOut,
  buyShares,
  canDeclareLord,
  conspiracyThreshold,
  credit,
  debit,
  dividendRate,
  influenceShare,
  marketFee,
  npcLevel,
  sellShares,
  settle,
  withResources,
  type HouseState,
} from "@hradby/rules";
import type { InfluenceError, InfluenceView, ShareOfferRequest, ShareTradeRequest } from "@hradby/shared";
import { and, eq, gt, sql } from "drizzle-orm";
import type { Clock } from "../clock.ts";
import type { Db, Tx } from "../db/client.ts";
import { buildings, cities, houses, npcHouses, plots, shareHoldings, shareOffers, shareTrades } from "../db/schema.ts";
import type { Change } from "../live/hub.ts";
import { activeLord, settleLord } from "./lord.ts";
import { loadInfluence, type NpcEstateNow } from "./npc.ts";
import { loadHousesLocked, lockCity, saveHouse, type CityRow, type LoadedHouse } from "./repository.ts";
import type { ServiceResult } from "./service.ts";
import { sharedLevels } from "./war.ts";

type Result<T> = { ok: true; value: T } | { ok: false; error: InfluenceError | "not_found" | "not_enough_resources" };
const fail = (error: InfluenceError | "not_found" | "not_enough_resources") => ({ ok: false as const, error });

/** Shares of every NPC house outside it: held by houses, or offered by them. */
async function sharesOut(tx: Tx | Db, npcId: string): Promise<Map<string, number>> {
  const [held, offered] = await Promise.all([
    tx.select().from(shareHoldings).where(eq(shareHoldings.npcHouseId, npcId)),
    tx.select().from(shareOffers).where(eq(shareOffers.npcHouseId, npcId)),
  ]);
  const out = new Map<string, number>();
  for (const h of held) out.set(h.houseId, (out.get(h.houseId) ?? 0) + h.count);
  for (const o of offered) out.set(o.sellerHouseId, (out.get(o.sellerHouseId) ?? 0) + o.count);
  return out;
}

const total = (m: ReadonlyMap<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

async function setHolding(tx: Tx, worldId: string, npcId: string, houseId: string, count: number) {
  if (count <= 0) {
    await tx.delete(shareHoldings).where(and(eq(shareHoldings.npcHouseId, npcId), eq(shareHoldings.houseId, houseId)));
    return;
  }
  await tx
    .insert(shareHoldings)
    .values({ worldId, npcHouseId: npcId, houseId, count })
    .onConflictDoUpdate({ target: [shareHoldings.npcHouseId, shareHoldings.houseId], set: { count } });
}

async function holding(tx: Tx, npcId: string, houseId: string): Promise<number> {
  const [row] = await tx
    .select({ count: shareHoldings.count })
    .from(shareHoldings)
    .where(and(eq(shareHoldings.npcHouseId, npcId), eq(shareHoldings.houseId, houseId)));
  return row?.count ?? 0;
}

/** Shares of an NPC house the house bought in the last game day. */
async function boughtToday(db: Tx | Db, npcId: string, houseId: string, now: number): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`coalesce(sum(${shareTrades.count}), 0)::int` })
    .from(shareTrades)
    .where(
      and(
        eq(shareTrades.npcHouseId, npcId),
        eq(shareTrades.buyerHouseId, houseId),
        gt(shareTrades.at, new Date(now - BALANCE.time.DAY_MS)),
      ),
    );
  return row?.n ?? 0;
}

async function addToTreasury(tx: Tx, cityId: string, silver: number) {
  if (silver <= 0) return;
  const [city] = await tx.select({ treasury: cities.treasury }).from(cities).where(eq(cities.id, cityId));
  const treasury = withResources(city?.treasury ?? {});
  treasury.silver += silver;
  await tx.update(cities).set({ treasury }).where(eq(cities.id, cityId));
}

/**
 * Takes an NPC house over for `taker` (it holds the takeover share count now): the other holders, offers
 * included, are bought out at the base price, and its plots and buildings, grown to their level now, become the
 * taker's. `states` holds every holder settled up to now and is updated in place.
 */
async function takeOver(
  tx: Tx,
  npc: NpcEstateNow,
  taker: string,
  out: Map<string, number>,
  states: Map<string, HouseState>,
  now: number,
): Promise<void> {
  for (const [houseId, silver] of buyOut(npc.value, out, taker)) {
    const payer = states.get(taker);
    const payee = states.get(houseId);
    if (!payer || !payee) throw new Error("A holder of the NPC house is not loaded");
    states.set(taker, debit(payer, { silver }));
    states.set(houseId, credit(payee, { silver }));
  }
  await tx.delete(shareHoldings).where(eq(shareHoldings.npcHouseId, npc.row.id));
  await tx.delete(shareOffers).where(eq(shareOffers.npcHouseId, npc.row.id));

  const age = now - npc.row.createdAt.getTime();
  const [last] = await tx
    .select({ order: sql<number>`coalesce(max(${buildings.workOrder}), 0)::int` })
    .from(buildings)
    .where(eq(buildings.houseId, taker));
  const estate = await tx.select().from(buildings).where(eq(buildings.npcHouseId, npc.row.id));
  for (const [i, b] of estate.entries()) {
    // The taker's own buildings keep their workers first; the taken ones queue after them.
    await tx
      .update(buildings)
      .set({ houseId: taker, npcHouseId: null, level: npcLevel(b.level, age), workOrder: (last?.order ?? 0) + 1 + i })
      .where(eq(buildings.id, b.id));
  }
  await tx.update(plots).set({ ownerHouseId: taker, npcHouseId: null }).where(eq(plots.npcHouseId, npc.row.id));
  await tx.update(npcHouses).set({ takenByHouseId: taker, takenAt: new Date(now) }).where(eq(npcHouses.id, npc.row.id));
}

/**
 * An exiled house (M8) gives up every share it holds or offers in its city's NPC houses: each is sold back to its
 * NPC house at the current price (fee by the market, none without one). Returns the house settled and paid. The
 * city lock and the house's lock are held.
 */
export async function sellAllShares(tx: Tx, city: CityRow, houseId: string, state: HouseState, now: number): Promise<HouseState> {
  const fee = marketFee(await sharedLevels(tx, city.id, "market")) ?? 0;
  const { npcs } = await loadInfluence(tx, city.id, now);
  let paid = settle(state, now);
  for (const npc of npcs) {
    const out = await sharesOut(tx, npc.row.id);
    const mine = out.get(houseId) ?? 0;
    if (mine <= 0) continue;
    const trade = sellShares(npc.value, total(out), mine, fee);
    paid = credit(paid, { silver: trade.silver });
    await addToTreasury(tx, city.id, trade.fee);
    await tx.insert(shareTrades).values({
      worldId: city.worldId,
      cityId: city.id,
      npcHouseId: npc.row.id,
      sellerHouseId: houseId,
      count: mine,
      silver: trade.silver,
      fee: trade.fee,
      at: new Date(now),
    });
    await tx.delete(shareOffers).where(and(eq(shareOffers.npcHouseId, npc.row.id), eq(shareOffers.sellerHouseId, houseId)));
    await setHolding(tx, city.worldId, npc.row.id, houseId, 0);
  }
  return paid;
}

export class InfluenceService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly publish: (change: Change) => void = () => {},
  ) {}

  async getInfluence(cityId: string, houseId: string): Promise<InfluenceView | null> {
    const now = this.clock.now();
    const [city] = await this.db.select().from(cities).where(eq(cities.id, cityId));
    if (!city) return null;
    const [{ influence, npcs }, houseRows, offerRows, market, townHall, [me]] = await Promise.all([
      loadInfluence(this.db, cityId, now),
      this.db.select({ id: houses.id, name: houses.name }).from(houses).where(eq(houses.cityId, cityId)),
      this.db.select().from(shareOffers).where(eq(shareOffers.cityId, cityId)).orderBy(shareOffers.price),
      sharedLevels(this.db, cityId, "market"),
      sharedLevels(this.db, cityId, "town_hall"),
      this.db.select({ cooldown: houses.lordCooldownUntil }).from(houses).where(eq(houses.id, houseId)),
    ]);
    const fee = marketFee(market);
    const lordId = activeLord(city, influence);
    const name = (id: string) => houseRows.find((h) => h.id === id)?.name ?? "";
    const share = influenceShare(influence, houseId);
    const cooldown = me?.cooldown?.getTime() ?? null;
    const declare = lordId
      ? lordId === houseId
        ? "already_lord"
        : "not_enough_influence"
      : canDeclareLord(share, townHall, cooldown, now);

    const npcViews = await Promise.all(
      npcs.map(async (n) => {
        const out = await sharesOut(this.db, n.row.id);
        const held = total(out);
        const lord = lordId === houseId;
        return {
          id: n.row.id,
          name: n.row.name,
          district: n.row.district as 0 | 1 | 2 | 3,
          value: Math.round(n.value),
          held,
          mine: n.holders.get(houseId) ?? 0,
          buyPrice: held < BALANCE.shares.perHouse ? buyShares(n.value, held, 1, fee ?? 0, lord).silver : 0,
          sellPrice: held > 0 ? sellShares(n.value, held, 1, fee ?? 0).silver : 0,
          dividendPerShare: dividendRate(n.baseValue, 1),
          canBuyToday: Math.max(0, BALANCE.shares.maxPerDay - (await boughtToday(this.db, n.row.id, houseId, now))),
        };
      }),
    );
    return {
      cityId,
      total: Math.round(influence.total),
      voting: Math.round(influence.voting),
      houses: houseRows
        .map((h) => ({
          id: h.id,
          name: h.name,
          influence: Math.round(influence.houses.get(h.id) ?? 0),
          share: influenceShare(influence, h.id),
        }))
        .toSorted((a, b) => b.influence - a.influence || a.name.localeCompare(b.name)),
      npcs: npcViews,
      offers: offerRows.map((o) => ({
        id: o.id,
        npcHouseId: o.npcHouseId,
        seller: { id: o.sellerHouseId, name: name(o.sellerHouseId) },
        count: o.count,
        price: o.price,
      })),
      fee,
      lord:
        lordId && city.lordSince
          ? {
              id: lordId,
              name: name(lordId),
              since: city.lordSince.getTime(),
              conspiracyBar: conspiracyThreshold(now - city.lordSince.getTime()),
            }
          : null,
      me: { influence: Math.round(influence.houses.get(houseId) ?? 0), share, declare, cooldownUntil: cooldown },
    };
  }

  /**
   * Runs a share action in a transaction: locks the city, works out the city's NPC houses and fee, loads and
   * settles the houses the action names (`touches`), and saves them afterwards with the action's changes.
   */
  private async trade<T>(
    houseId: string,
    npcId: string,
    touches: (npc: NpcEstateNow, out: Map<string, number>) => Promise<string[]>,
    act: (ctx: {
      tx: Tx;
      city: CityRow;
      npc: NpcEstateNow;
      out: Map<string, number>;
      fee: number;
      lord: string | null;
      states: Map<string, HouseState>;
      now: number;
    }) => Promise<Result<T>>,
  ): Promise<ServiceResult<T>> {
    const now = this.clock.now();
    const outcome = await this.db.transaction(async (tx) => {
      const [house] = await tx.select({ cityId: houses.cityId }).from(houses).where(eq(houses.id, houseId));
      if (!house) return fail("not_found");
      const city = await lockCity(tx, house.cityId);
      if (!city) return fail("not_found");
      const fee = marketFee(await sharedLevels(tx, city.id, "market"));
      if (fee === null) return fail("no_market");
      const { influence, npcs } = await loadInfluence(tx, city.id, now);
      const npc = npcs.find((n) => n.row.id === npcId);
      if (!npc) return fail("not_found");
      const lord = await settleLord(tx, city, influence);
      const out = await sharesOut(tx, npcId);

      const loaded: Map<string, LoadedHouse> = await loadHousesLocked(tx, [houseId, ...(await touches(npc, out))]);
      const states = new Map([...loaded].map(([id, l]) => [id, settle(l.state, now)]));
      const result = await act({ tx, city, npc, out, fee, lord, states, now });
      if (!result.ok) return result;
      for (const [id, l] of loaded) {
        const state = states.get(id);
        if (state) await saveHouse(tx, l.row, state);
      }
      return { ok: true as const, value: { value: result.value, cityId: city.id, houses: [...loaded.keys()] } };
    });
    if (!outcome.ok) return outcome;
    this.publish({ cityId: outcome.value.cityId, city: ["influence", "council", "city", "treasury"], houses: outcome.value.houses });
    return { ok: true, value: outcome.value.value };
  }

  /** Shares bought from the NPC house itself, at its rising price. Reaching the takeover count takes it over. */
  buyFromNpc(houseId: string, input: ShareTradeRequest): Promise<ServiceResult<{ takenOver: boolean }>> {
    return this.trade(
      houseId,
      input.npcHouseId,
      // A takeover pays out every other holder.
      async (_npc, out) => [...out.keys()],
      async ({ tx, city, npc, out, fee, lord, states, now }) => {
        if (total(out) + input.count > BALANCE.shares.perHouse) return fail("shares_sold_out");
        if ((await boughtToday(tx, npc.row.id, houseId, now)) + input.count > BALANCE.shares.maxPerDay) {
          return fail("daily_share_limit");
        }
        const trade = buyShares(npc.value, total(out), input.count, fee, lord === houseId);
        const mine = (await holding(tx, npc.row.id, houseId)) + input.count;
        const takes = mine >= BALANCE.shares.takeover;
        const payout = takes ? [...buyOut(npc.value, out, houseId).values()].reduce((a, b) => a + b, 0) : 0;
        const buyer = states.get(houseId);
        if (!buyer || buyer.resources.silver + 1e-6 < trade.silver + payout) return fail("not_enough_resources");
        states.set(houseId, debit(buyer, { silver: trade.silver }));
        await addToTreasury(tx, city.id, trade.fee);
        await tx.insert(shareTrades).values({
          worldId: city.worldId,
          cityId: city.id,
          npcHouseId: npc.row.id,
          buyerHouseId: houseId,
          count: input.count,
          silver: trade.silver,
          fee: trade.fee,
          at: new Date(now),
        });
        await setHolding(tx, city.worldId, npc.row.id, houseId, mine);
        if (takes) {
          out.set(houseId, (out.get(houseId) ?? 0) + input.count);
          await takeOver(tx, npc, houseId, out, states, now);
        }
        return { ok: true, value: { takenOver: takes } };
      },
    );
  }

  /** Shares sold back to the NPC house, at its price falling back. */
  sellToNpc(houseId: string, input: ShareTradeRequest): Promise<ServiceResult<{ silver: number }>> {
    return this.trade(
      houseId,
      input.npcHouseId,
      async () => [],
      async ({ tx, city, npc, out, fee, states, now }) => {
        const mine = await holding(tx, npc.row.id, houseId);
        if (mine < input.count) return fail("not_enough_shares");
        const trade = sellShares(npc.value, total(out), input.count, fee);
        const seller = states.get(houseId);
        if (!seller) return fail("not_found");
        states.set(houseId, credit(seller, { silver: trade.silver }));
        await addToTreasury(tx, city.id, trade.fee);
        await tx.insert(shareTrades).values({
          worldId: city.worldId,
          cityId: city.id,
          npcHouseId: npc.row.id,
          sellerHouseId: houseId,
          count: input.count,
          silver: trade.silver,
          fee: trade.fee,
          at: new Date(now),
        });
        await setHolding(tx, city.worldId, npc.row.id, houseId, mine - input.count);
        return { ok: true, value: { silver: trade.silver } };
      },
    );
  }

  /** Offers shares to the other houses at a price per share; they leave the house's holding until sold or withdrawn. */
  offer(houseId: string, input: ShareOfferRequest): Promise<ServiceResult<{ id: string }>> {
    return this.trade(
      houseId,
      input.npcHouseId,
      async () => [],
      async ({ tx, city, npc }) => {
        const mine = await holding(tx, npc.row.id, houseId);
        if (mine < input.count) return fail("not_enough_shares");
        await setHolding(tx, city.worldId, npc.row.id, houseId, mine - input.count);
        const [row] = await tx
          .insert(shareOffers)
          .values({
            worldId: city.worldId,
            cityId: city.id,
            npcHouseId: npc.row.id,
            sellerHouseId: houseId,
            count: input.count,
            price: input.price,
          })
          .returning({ id: shareOffers.id });
        if (!row) throw new Error("Offer insert returned nothing");
        return { ok: true, value: { id: row.id } };
      },
    );
  }

  /** Withdraws an offer: its shares return to the seller's holding. */
  async withdraw(houseId: string, offerId: string): Promise<ServiceResult<{ ok: true }>> {
    const [offer] = await this.db.select().from(shareOffers).where(eq(shareOffers.id, offerId));
    if (!offer || offer.sellerHouseId !== houseId) return { ok: false, error: "not_found" };
    return this.trade(
      houseId,
      offer.npcHouseId,
      async () => [],
      async ({ tx, city }) => {
        const [still] = await tx.select().from(shareOffers).where(eq(shareOffers.id, offerId));
        if (!still) return fail("not_found");
        await tx.delete(shareOffers).where(eq(shareOffers.id, offerId));
        const mine = await holding(tx, still.npcHouseId, houseId);
        await setHolding(tx, city.worldId, still.npcHouseId, houseId, mine + still.count);
        return { ok: true, value: { ok: true as const } };
      },
    );
  }

  /** Buys shares from another house's offer; the fee comes out of the seller's silver. */
  async accept(houseId: string, offerId: string, count: number): Promise<ServiceResult<{ takenOver: boolean }>> {
    const [offer] = await this.db.select().from(shareOffers).where(eq(shareOffers.id, offerId));
    if (!offer) return { ok: false, error: "not_found" };
    if (offer.sellerHouseId === houseId) return { ok: false, error: "own_offer" };
    return this.trade(
      houseId,
      offer.npcHouseId,
      async (_npc, out) => [offer.sellerHouseId, ...out.keys()],
      async ({ tx, city, npc, out, fee, states, now }) => {
        const [still] = await tx.select().from(shareOffers).where(eq(shareOffers.id, offerId));
        if (!still || still.count < count) return fail("not_enough_shares");
        if ((await boughtToday(tx, npc.row.id, houseId, now)) + count > BALANCE.shares.maxPerDay) {
          return fail("daily_share_limit");
        }
        const silver = still.price * count;
        const cut = Math.ceil(silver * fee);
        const mine = (await holding(tx, npc.row.id, houseId)) + count;
        const takes = mine >= BALANCE.shares.takeover;
        // After this trade the seller holds `count` fewer of the offered shares, the buyer `count` more.
        const after = new Map(out);
        after.set(still.sellerHouseId, (after.get(still.sellerHouseId) ?? 0) - count);
        after.set(houseId, (after.get(houseId) ?? 0) + count);
        const payout = takes ? [...buyOut(npc.value, after, houseId).values()].reduce((a, b) => a + b, 0) : 0;
        const buyer = states.get(houseId);
        const seller = states.get(still.sellerHouseId);
        if (!buyer || !seller) return fail("not_found");
        if (buyer.resources.silver + 1e-6 < silver + payout) return fail("not_enough_resources");
        states.set(houseId, debit(buyer, { silver }));
        states.set(still.sellerHouseId, credit(seller, { silver: silver - cut }));
        await addToTreasury(tx, city.id, cut);
        if (still.count === count) await tx.delete(shareOffers).where(eq(shareOffers.id, offerId));
        else await tx.update(shareOffers).set({ count: still.count - count }).where(eq(shareOffers.id, offerId));
        await tx.insert(shareTrades).values({
          worldId: city.worldId,
          cityId: city.id,
          npcHouseId: npc.row.id,
          buyerHouseId: houseId,
          sellerHouseId: still.sellerHouseId,
          count,
          silver,
          fee: cut,
          at: new Date(now),
        });
        await setHolding(tx, city.worldId, npc.row.id, houseId, mine);
        if (takes) await takeOver(tx, npc, houseId, after, states, now);
        return { ok: true, value: { takenOver: takes } };
      },
    );
  }

  /** The house declares itself lord of its city, if it holds more than half of it and the city has a town hall. */
  async declareLord(houseId: string): Promise<ServiceResult<{ ok: true }>> {
    const now = this.clock.now();
    const outcome = await this.db.transaction(async (tx) => {
      const [house] = await tx.select().from(houses).where(eq(houses.id, houseId));
      if (!house) return fail("not_found");
      const city = await lockCity(tx, house.cityId);
      if (!city) return fail("not_found");
      const { influence } = await loadInfluence(tx, city.id, now);
      const lord = await settleLord(tx, city, influence);
      if (lord) return fail(lord === houseId ? "already_lord" : "not_enough_influence");
      const error = canDeclareLord(
        influenceShare(influence, houseId),
        await sharedLevels(tx, city.id, "town_hall"),
        house.lordCooldownUntil?.getTime() ?? null,
        now,
      );
      if (error) return fail(error);
      await tx.update(cities).set({ lordHouseId: houseId, lordSince: new Date(now) }).where(eq(cities.id, city.id));
      return { ok: true as const, value: { cityId: city.id } };
    });
    if (!outcome.ok) return outcome;
    this.publish({ cityId: outcome.value.cityId, city: ["influence", "council"] });
    return { ok: true, value: { ok: true } };
  }
}

