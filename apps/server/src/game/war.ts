import { randomInt } from "node:crypto";
import {
  BALANCE,
  RESOURCE_IDS,
  credit,
  dismiss,
  generateCityLayout,
  canWage,
  isProtected,
  mapDistance,
  marchDuration,
  nextTributeAt,
  recruit,
  seize,
  settle,
  siegeTargets,
  simulateSiege,
  sitePosition,
  splitLoot,
  withResources,
  type CouncilError,
  type GateSide,
  type MapPoint,
  type ProposalAction,
  type ResourceId,
  type SharedBuildingType,
} from "@hradby/rules";
import type {
  CampaignView,
  DefenseRequest,
  DefenseTotals,
  HouseView,
  RetinueRequest,
  SiegeView,
  VassalView,
  WarView,
} from "@hradby/shared";
import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { Clock } from "../clock.ts";
import type { Db, DbOrTx, Tx } from "../db/client.ts";
import { buildings, campaignContributions, campaigns, cities, houses, plots } from "../db/schema.ts";
import { scheduleEvent, type EventHandlers } from "../events/queue.ts";
import type { Change } from "../live/hub.ts";
import { flushTreasury, loadHousesLocked, lockCities, lockCity, saveHouse, type CityRow } from "./repository.ts";
import { lockHouse, toHouseView, type GameService, type ServiceResult } from "./service.ts";
import { avenge, grudgesOf, sideMorale } from "./exile.ts";
import { areAllies } from "./world.ts";

export const CAMPAIGN_DEPART = "campaign_depart";
export const CAMPAIGN_ARRIVE = "campaign_arrive";
export const SIEGE_ASSAULT = "siege_assault";
export const SIEGE_PEACE = "siege_peace";
export const CAMPAIGN_RETURN = "campaign_return";
export const TRIBUTE_DUE = "tribute_due";

type CampaignRow = typeof campaigns.$inferSelect;
type CampaignStatus = CampaignRow["status"];

/** A campaign that still binds its city: only one at a time. */
const ACTIVE: CampaignStatus[] = ["mustering", "marching", "besieging", "returning"];
/** A campaign that threatens its target: a city faces one army at a time. */
const THREATENING: CampaignStatus[] = ["mustering", "marching", "besieging"];
const HISTORY_LENGTH = 10;

interface CampaignPayload {
  campaignId: string;
}
interface TributePayload {
  vassalCityId: string;
  overlordCityId: string;
  since: number;
}

// ---- Helpers

async function campaignById(db: DbOrTx, id: string): Promise<CampaignRow | null> {
  const [row] = await db.select().from(campaigns).where(eq(campaigns.id, id));
  return row ?? null;
}

/** Positions of a world's cities on the regional map. */
async function cityPositions(db: DbOrTx, worldId: string): Promise<Map<string, MapPoint>> {
  const rows = await db.select({ id: cities.id, site: cities.site }).from(cities).where(eq(cities.worldId, worldId));
  return new Map(rows.map((r) => [r.id, sitePosition(r.site)]));
}

async function marchBetween(db: DbOrTx, worldId: string, from: string, to: string): Promise<number> {
  const positions = await cityPositions(db, worldId);
  const a = positions.get(from);
  const b = positions.get(to);
  if (!a || !b) throw new Error(`City ${from} or ${to} missing from the map`);
  return marchDuration(mapDistance(a, b));
}

/**
 * When the city was last besieged (the assault, or the peace that ended the siege); the protection that follows
 * a siege counts from then. Null when it never was.
 */
export async function lastSiegeAt(db: DbOrTx, cityId: string): Promise<number | null> {
  const [row] = await db
    .select({ at: sql<Date | null>`max(${campaigns.assaultAt})` })
    .from(campaigns)
    .where(and(eq(campaigns.targetCityId, cityId), inArray(campaigns.status, ["returning", "done"])));
  return row?.at ? new Date(row.at).getTime() : null;
}

/** Sum of the levels of a city's working shared buildings of one type. */
export async function sharedLevels(db: DbOrTx, cityId: string, type: SharedBuildingType): Promise<number> {
  const rows = await db
    .select({ level: buildings.level })
    .from(buildings)
    .where(and(eq(buildings.cityId, cityId), isNull(buildings.houseId), isNull(buildings.npcHouseId), eq(buildings.type, type)));
  return rows.reduce((total, r) => total + r.level, 0);
}

/** True while an army besieges the city; council votes are short then. */
export async function isUnderSiege(db: DbOrTx, cityId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(and(eq(campaigns.targetCityId, cityId), eq(campaigns.status, "besieging")))
    .limit(1);
  return !!row;
}

async function houseCount(db: DbOrTx, cityId: string): Promise<number> {
  const rows = await db.select({ id: houses.id }).from(houses).where(eq(houses.cityId, cityId));
  return rows.length;
}

async function contributionsOf(db: DbOrTx, campaignId: string) {
  return db
    .select()
    .from(campaignContributions)
    .where(eq(campaignContributions.campaignId, campaignId))
    .orderBy(asc(campaignContributions.houseId));
}

// ---- Council actions (the caller holds the proposing city's lock)

export async function validateCampaign(
  tx: Tx,
  city: CityRow,
  action: Extract<ProposalAction, { type: "campaign" }>,
  now: number,
): Promise<CouncilError | "not_found" | null> {
  if (action.targetCityId === city.id) return "same_city";
  // Settlements of too few houses stay out of the war (M8).
  if (!canWage(await houseCount(tx, city.id))) return "too_few_houses";
  const [target] = await tx.select().from(cities).where(eq(cities.id, action.targetCityId));
  if (!target || target.worldId !== city.worldId) return "not_found";
  if (!canWage(await houseCount(tx, target.id))) return "target_too_small";
  if (target.overlordCityId === city.id) return "target_is_vassal";
  if (await areAllies(tx, city.id, target.id)) return "target_is_ally";
  if (isProtected(target.foundedAt?.getTime() ?? null, now, await lastSiegeAt(tx, target.id))) return "target_protected";
  const [own] = await tx
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(and(eq(campaigns.cityId, city.id), inArray(campaigns.status, ACTIVE)))
    .limit(1);
  if (own) return "campaign_active";
  const [threat] = await tx
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(and(eq(campaigns.targetCityId, target.id), inArray(campaigns.status, THREATENING)))
    .limit(1);
  return threat ? "target_busy" : null;
}

/** A passed campaign starts mustering: houses pledge men until the army sets out. */
export async function startCampaign(
  tx: Tx,
  city: CityRow,
  action: Extract<ProposalAction, { type: "campaign" }>,
  now: number,
): Promise<number> {
  const departsAt = now + BALANCE.war.musterDurationMs;
  const [row] = await tx
    .insert(campaigns)
    .values({
      worldId: city.worldId,
      cityId: city.id,
      targetCityId: action.targetCityId,
      gate: action.gate,
      status: "mustering",
      seed: randomInt(2 ** 31 - 1),
      departsAt: new Date(departsAt),
      createdAt: new Date(now),
    })
    .returning({ id: campaigns.id });
  if (!row) throw new Error("Campaign insert returned nothing");
  await scheduleEvent(tx, {
    worldId: city.worldId,
    type: CAMPAIGN_DEPART,
    dueAt: departsAt,
    payload: { campaignId: row.id } satisfies CampaignPayload,
  });
  return departsAt;
}

export async function validatePeace(
  tx: Tx,
  city: CityRow,
  action: Extract<ProposalAction, { type: "accept_peace" }>,
): Promise<CouncilError | null> {
  const campaign = await campaignById(tx, action.campaignId);
  return campaign && campaign.targetCityId === city.id && campaign.status === "besieging" ? null : "no_siege";
}

/**
 * Peace touches both cities, so it is carried out by an event right away, which locks them in order.
 * If the assault comes first, the event finds the siege over and does nothing.
 */
export async function acceptPeace(
  tx: Tx,
  city: CityRow,
  action: Extract<ProposalAction, { type: "accept_peace" }>,
  now: number,
): Promise<number> {
  await scheduleEvent(tx, {
    worldId: city.worldId,
    type: SIEGE_PEACE,
    dueAt: now,
    payload: { campaignId: action.campaignId } satisfies CampaignPayload,
  });
  return now;
}

// ---- Vassalage

/** Makes `vassal` a vassal of `overlord` from `now` and schedules its first tribute. Both cities are locked. */
async function subjugate(tx: Tx, vassal: CityRow, overlord: CityRow, now: number): Promise<number> {
  await tx.update(cities).set({ overlordCityId: overlord.id, vassalSince: new Date(now) }).where(eq(cities.id, vassal.id));
  const dueAt = nextTributeAt(now, now);
  await scheduleEvent(tx, {
    worldId: vassal.worldId,
    type: TRIBUTE_DUE,
    dueAt,
    payload: { vassalCityId: vassal.id, overlordCityId: overlord.id, since: now } satisfies TributePayload,
  });
  return dueAt;
}

/**
 * The outcome both a won siege and accepted peace lead to: the target becomes the attacker's vassal,
 * unless the attacker was the target's vassal, in which case the revolt frees it.
 */
async function settleConquest(tx: Tx, attacker: CityRow, target: CityRow, now: number): Promise<number | null> {
  if (attacker.overlordCityId === target.id) {
    await tx.update(cities).set({ overlordCityId: null, vassalSince: null }).where(eq(cities.id, attacker.id));
    return null;
  }
  return subjugate(tx, target, attacker, now);
}

// ---- Events

export function warEventHandlers(onScheduled: (dueAt: number) => void = () => {}): EventHandlers {
  return {
    [CAMPAIGN_DEPART]: async (tx, event) => {
      const { campaignId } = event.payload as unknown as CampaignPayload;
      const at = event.dueAt.getTime();
      const campaign = await campaignById(tx, campaignId);
      if (!campaign) throw new Error(`Campaign ${campaignId} missing`);
      await lockCity(tx, campaign.cityId);
      if (campaign.status !== "mustering") return;

      // Pledges are capped by the men each house has at home now.
      const pledges = await contributionsOf(tx, campaignId);
      const loaded = await loadHousesLocked(
        tx,
        pledges.map((p) => p.houseId),
      );
      let total = 0;
      for (const pledge of pledges) {
        const house = loaded.get(pledge.houseId);
        const sent = house ? Math.min(pledge.men, house.state.retinue) : 0;
        const where = and(eq(campaignContributions.campaignId, campaignId), eq(campaignContributions.houseId, pledge.houseId));
        if (!house || sent === 0) {
          await tx.delete(campaignContributions).where(where);
          continue;
        }
        const settled = settle(house.state, at);
        await saveHouse(tx, house.row, { ...settled, retinue: settled.retinue - sent, away: settled.away + sent });
        await tx.update(campaignContributions).set({ men: sent }).where(where);
        total += sent;
      }

      const touched = [...loaded.keys()];
      if (total === 0) {
        await tx.update(campaigns).set({ status: "disbanded" }).where(eq(campaigns.id, campaignId));
        return { cityId: campaign.cityId, city: ["war"], houses: touched };
      }
      const arrivesAt = at + (await marchBetween(tx, campaign.worldId, campaign.cityId, campaign.targetCityId));
      await tx.update(campaigns).set({ status: "marching", arrivesAt: new Date(arrivesAt) }).where(eq(campaigns.id, campaignId));
      await scheduleEvent(tx, { worldId: campaign.worldId, type: CAMPAIGN_ARRIVE, dueAt: arrivesAt, payload: { campaignId } });
      onScheduled(arrivesAt);
      // The target sees the army from the moment it sets out.
      return [
        { cityId: campaign.cityId, city: ["war"], houses: touched },
        { cityId: campaign.targetCityId, city: ["war"] },
      ];
    },

    [CAMPAIGN_ARRIVE]: async (tx, event) => {
      const { campaignId } = event.payload as unknown as CampaignPayload;
      const campaign = await campaignById(tx, campaignId);
      if (!campaign) throw new Error(`Campaign ${campaignId} missing`);
      await lockCity(tx, campaign.targetCityId);
      if (campaign.status !== "marching") return;
      const assaultAt = event.dueAt.getTime() + BALANCE.war.siegeDurationMs;
      await tx.update(campaigns).set({ status: "besieging", assaultAt: new Date(assaultAt) }).where(eq(campaigns.id, campaignId));
      await scheduleEvent(tx, { worldId: campaign.worldId, type: SIEGE_ASSAULT, dueAt: assaultAt, payload: { campaignId } });
      onScheduled(assaultAt);
      return [
        { cityId: campaign.targetCityId, city: ["war", "city", "council"] },
        { cityId: campaign.cityId, city: ["war"] },
      ];
    },

    [SIEGE_ASSAULT]: async (tx, event) => {
      const { campaignId } = event.payload as unknown as CampaignPayload;
      const now = event.dueAt.getTime();
      const campaign = await campaignById(tx, campaignId);
      if (!campaign) throw new Error(`Campaign ${campaignId} missing`);
      const locked = await lockCities(tx, [campaign.cityId, campaign.targetCityId]);
      const attackerCity = locked.get(campaign.cityId);
      if (!attackerCity || !locked.has(campaign.targetCityId)) throw new Error("Siege cities missing");
      if (campaign.status !== "besieging") return;

      // Every defending house is settled up to now (its tax goes into the treasury the victors may loot).
      const target = await flushTreasury(tx, campaign.targetCityId, now);
      const defenderRows = await tx.select().from(houses).where(eq(houses.cityId, target.id)).orderBy(asc(houses.id));
      const contributions = await contributionsOf(tx, campaignId);
      const buildingRows = await tx
        .select({ building: buildings, plot: plots })
        .from(buildings)
        .innerJoin(plots, eq(plots.id, buildings.plotId))
        .where(eq(buildings.cityId, target.id));
      const gate = campaign.gate;
      const reached = siegeTargets(
        generateCityLayout(target.layout),
        gate,
        buildingRows.map(({ building, plot }) => ({
          buildingId: building.id,
          plotId: plot.id,
          level: building.level,
          x: plot.x,
          y: plot.y,
          kind: plot.kind,
          gate: plot.gate as GateSide,
        })),
      );

      const attackers = contributions.map((c) => ({ houseId: c.houseId, men: c.men }));
      const defenders = defenderRows.map((h) => ({ houseId: h.id, men: h.retinue, post: h.defensePost, sortie: h.sortie }));
      const result = simulateSiege({
        seed: campaign.seed,
        attackers,
        defenders,
        attackerBarracks: await sharedLevels(tx, attackerCity.id, "barracks"),
        defenderBarracks: await sharedLevels(tx, target.id, "barracks"),
        // Exiles fight harder against the city that drove them out (M8).
        attackerMorale: await sideMorale(tx, target.id, attackers),
        defenderMorale: await sideMorale(tx, attackerCity.id, defenders),
        wallsLevel: target.wallsLevel,
        gateLevel: target.gateLevels[gate],
        rural: reached.rural,
        city: reached.city,
      });

      for (const h of defenderRows) {
        const lost = result.defenderLosses[h.id] ?? 0;
        if (lost > 0) await tx.update(houses).set({ retinue: Math.max(0, h.retinue - lost) }).where(eq(houses.id, h.id));
      }
      for (const d of result.damage) {
        if (d.level === 0) await tx.delete(buildings).where(eq(buildings.id, d.buildingId));
        else await tx.update(buildings).set({ level: d.level }).where(eq(buildings.id, d.buildingId));
      }
      for (const c of contributions) {
        await tx
          .update(campaignContributions)
          .set({ survivors: Math.max(0, c.men - (result.attackerLosses[c.houseId] ?? 0)) })
          .where(and(eq(campaignContributions.campaignId, campaignId), eq(campaignContributions.houseId, c.houseId)));
      }
      // Every man who fought counts for his house in the season ranking, on either side.
      const fought = [
        ...contributions.map((c) => ({ id: c.houseId, men: c.men })),
        ...defenderRows.map((h) => ({ id: h.id, men: h.retinue })),
      ];
      for (const f of fought.filter((x) => x.men > 0)) {
        await tx.update(houses).set({ battle: sql`${houses.battle} + ${f.men}` }).where(eq(houses.id, f.id));
      }

      let loot: Record<ResourceId, number> | null = null;
      if (result.winner === "attackers") {
        const seized = seize(withResources(target.treasury), BALANCE.war.lootShare, await sharedLevels(tx, target.id, "granary"));
        loot = seized.taken;
        await tx.update(cities).set({ treasury: seized.left }).where(eq(cities.id, target.id));
        const tribute = await settleConquest(tx, attackerCity, target, now);
        if (tribute !== null) onScheduled(tribute);
        await avenge(
          tx,
          target.id,
          contributions.filter((c) => c.men > 0).map((c) => c.houseId),
          now,
        );
      }

      const returnsAt = now + (await marchBetween(tx, campaign.worldId, campaign.cityId, campaign.targetCityId));
      const { log, ...summary } = result;
      await tx
        .update(campaigns)
        .set({
          status: "returning",
          outcome: result.winner === "attackers" ? "victory" : "defeat",
          returnsAt: new Date(returnsAt),
          log,
          result: summary,
          loot,
        })
        .where(eq(campaigns.id, campaignId));
      await scheduleEvent(tx, { worldId: campaign.worldId, type: CAMPAIGN_RETURN, dueAt: returnsAt, payload: { campaignId } });
      onScheduled(returnsAt);

      return [
        {
          cityId: target.id,
          city: ["war", "city", "treasury", "council"],
          houses: defenderRows.map((h) => h.id),
        },
        { cityId: attackerCity.id, city: ["war", "city"] },
      ];
    },

    [SIEGE_PEACE]: async (tx, event) => {
      const { campaignId } = event.payload as unknown as CampaignPayload;
      const now = event.dueAt.getTime();
      const campaign = await campaignById(tx, campaignId);
      if (!campaign) throw new Error(`Campaign ${campaignId} missing`);
      const locked = await lockCities(tx, [campaign.cityId, campaign.targetCityId]);
      const attacker = locked.get(campaign.cityId);
      const target = locked.get(campaign.targetCityId);
      if (!attacker || !target) throw new Error("Siege cities missing");
      if (campaign.status !== "besieging") return;

      const tribute = await settleConquest(tx, attacker, target, now);
      if (tribute !== null) onScheduled(tribute);
      // Nobody fought: every man comes home.
      const contributions = await contributionsOf(tx, campaignId);
      await avenge(
        tx,
        target.id,
        contributions.filter((c) => c.men > 0).map((c) => c.houseId),
        now,
      );
      for (const c of contributions) {
        await tx
          .update(campaignContributions)
          .set({ survivors: c.men })
          .where(and(eq(campaignContributions.campaignId, campaignId), eq(campaignContributions.houseId, c.houseId)));
      }
      const returnsAt = now + (await marchBetween(tx, campaign.worldId, campaign.cityId, campaign.targetCityId));
      await tx
        .update(campaigns)
        // The siege ends here, before its assault: the protection after a siege counts from now.
        .set({ status: "returning", outcome: "peace", assaultAt: new Date(now), returnsAt: new Date(returnsAt) })
        .where(eq(campaigns.id, campaignId));
      await scheduleEvent(tx, { worldId: campaign.worldId, type: CAMPAIGN_RETURN, dueAt: returnsAt, payload: { campaignId } });
      onScheduled(returnsAt);
      return [
        { cityId: target.id, city: ["war", "city", "council"] },
        { cityId: attacker.id, city: ["war", "city"] },
      ];
    },

    [CAMPAIGN_RETURN]: async (tx, event) => {
      const { campaignId } = event.payload as unknown as CampaignPayload;
      const at = event.dueAt.getTime();
      const campaign = await campaignById(tx, campaignId);
      if (!campaign) throw new Error(`Campaign ${campaignId} missing`);
      await lockCity(tx, campaign.cityId);
      if (campaign.status !== "returning") return;

      const contributions = await contributionsOf(tx, campaignId);
      const loaded = await loadHousesLocked(
        tx,
        contributions.map((c) => c.houseId),
      );
      const shares = campaign.loot ? splitLoot(withResources(campaign.loot), contributions) : new Map();
      for (const c of contributions) {
        const house = loaded.get(c.houseId);
        if (!house) continue;
        const settled = settle(house.state, at);
        const back = {
          ...settled,
          away: Math.max(0, settled.away - c.men),
          retinue: settled.retinue + (c.survivors ?? c.men),
        };
        await saveHouse(tx, house.row, credit(back, shares.get(c.houseId) ?? {}));
      }
      await tx.update(campaigns).set({ status: "done" }).where(eq(campaigns.id, campaignId));
      return { cityId: campaign.cityId, city: ["war"], houses: [...loaded.keys()] };
    },

    [TRIBUTE_DUE]: async (tx, event) => {
      const { vassalCityId, overlordCityId, since } = event.payload as unknown as TributePayload;
      const now = event.dueAt.getTime();
      const locked = await lockCities(tx, [vassalCityId, overlordCityId]);
      const vassal = locked.get(vassalCityId);
      const overlord = locked.get(overlordCityId);
      // The vassalage this event belongs to may have ended (revolt, another conqueror).
      if (!vassal || !overlord || vassal.overlordCityId !== overlordCityId || vassal.vassalSince?.getTime() !== since) return;

      const flushed = await flushTreasury(tx, vassalCityId, now);
      const { taken, left } = seize(
        withResources(flushed.treasury),
        BALANCE.war.tributeShare,
        await sharedLevels(tx, vassalCityId, "granary"),
      );
      const overlordTreasury = withResources(overlord.treasury);
      for (const r of RESOURCE_IDS) overlordTreasury[r] += taken[r];
      await tx.update(cities).set({ treasury: left }).where(eq(cities.id, vassalCityId));
      await tx.update(cities).set({ treasury: overlordTreasury }).where(eq(cities.id, overlordCityId));

      const next = nextTributeAt(since, now);
      await scheduleEvent(tx, { worldId: vassal.worldId, type: TRIBUTE_DUE, dueAt: next, payload: event.payload });
      onScheduled(next);
      return [
        { cityId: vassalCityId, city: ["treasury", "war"] },
        { cityId: overlordCityId, city: ["treasury", "war"] },
      ];
    },
  };
}

// ---- Reads and house actions

export class WarService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly game: GameService,
    private readonly publish: (change: Change) => void = () => {},
  ) {}

  private async views(rows: CampaignRow[], houseId: string): Promise<CampaignView[]> {
    if (rows.length === 0) return [];
    const cityIds = [...new Set(rows.flatMap((r) => [r.cityId, r.targetCityId]))];
    const [names, pledges] = await Promise.all([
      this.db.select({ id: cities.id, name: cities.name }).from(cities).where(inArray(cities.id, cityIds)),
      this.db
        .select()
        .from(campaignContributions)
        .where(
          inArray(
            campaignContributions.campaignId,
            rows.map((r) => r.id),
          ),
        ),
    ]);
    const city = (id: string) => ({ id, name: names.find((n) => n.id === id)?.name ?? "" });
    return rows.map((r) => {
      const mine = pledges.filter((p) => p.campaignId === r.id);
      return {
        id: r.id,
        attacker: city(r.cityId),
        target: city(r.targetCityId),
        gate: r.gate,
        status: r.status,
        departsAt: r.departsAt.getTime(),
        arrivesAt: r.arrivesAt?.getTime() ?? null,
        assaultAt: r.assaultAt?.getTime() ?? null,
        returnsAt: r.returnsAt?.getTime() ?? null,
        men: mine.reduce((total, p) => total + p.men, 0),
        myMen: mine.find((p) => p.houseId === houseId)?.men ?? 0,
        outcome: r.outcome,
        loot: r.loot ?? null,
        hasLog: r.log !== null,
      };
    });
  }

  async getWar(cityId: string, houseId: string): Promise<WarView> {
    const [me] = await this.db.select().from(cities).where(eq(cities.id, cityId));
    if (!me) throw new Error(`City ${cityId} missing`);
    const now = this.clock.now();
    const worldCities = await this.db
      .select({
        id: cities.id,
        name: cities.name,
        overlordCityId: cities.overlordCityId,
        vassalSince: cities.vassalSince,
      })
      .from(cities)
      .where(eq(cities.worldId, me.worldId));
    const counts = await this.db.select({ cityId: houses.cityId }).from(houses).where(eq(houses.worldId, me.worldId));
    const positions = await cityPositions(this.db, me.worldId);
    const here = positions.get(cityId) ?? { x: 0, y: 0 };

    const vassalView = (c: (typeof worldCities)[number]): VassalView => {
      const since = c.vassalSince?.getTime() ?? now;
      return { id: c.id, name: c.name, since, nextTributeAt: nextTributeAt(since, now) };
    };
    const overlord = worldCities.find((c) => c.id === me.overlordCityId);

    const [outgoing, incoming, history] = await Promise.all([
      this.db
        .select()
        .from(campaigns)
        .where(and(eq(campaigns.cityId, cityId), inArray(campaigns.status, ACTIVE)))
        .orderBy(desc(campaigns.createdAt)),
      this.db
        .select()
        .from(campaigns)
        .where(and(eq(campaigns.targetCityId, cityId), inArray(campaigns.status, ["marching", "besieging"])))
        .orderBy(asc(campaigns.departsAt)),
      this.db
        .select()
        .from(campaigns)
        .where(and(or(eq(campaigns.cityId, cityId), eq(campaigns.targetCityId, cityId)), isNotNull(campaigns.outcome)))
        .orderBy(desc(campaigns.returnsAt), desc(campaigns.id))
        .limit(HISTORY_LENGTH),
    ]);

    const defenders = await this.db
      .select({ retinue: houses.retinue, post: houses.defensePost, sortie: houses.sortie })
      .from(houses)
      .where(eq(houses.cityId, cityId));
    const defense: DefenseTotals = { wall: 0, gate: 0, fire: 0, sortie: 0 };
    for (const d of defenders) {
      defense[d.post] += d.retinue;
      if (d.sortie) defense.sortie += d.retinue;
    }

    return {
      cityId,
      outOfWar: !canWage(counts.filter((h) => h.cityId === cityId).length),
      minHouses: BALANCE.war.minHouses,
      cities: worldCities
        .filter((c) => c.id !== cityId)
        .map((c) => {
          const distance = mapDistance(here, positions.get(c.id) ?? here);
          return {
            id: c.id,
            name: c.name,
            houseCount: counts.filter((h) => h.cityId === c.id).length,
            distance,
            marchMs: marchDuration(distance),
            overlordCityId: c.overlordCityId,
            outOfWar: !canWage(counts.filter((h) => h.cityId === c.id).length),
          };
        })
        .toSorted((a, b) => a.distance - b.distance || a.name.localeCompare(b.name)),
      overlord: overlord ? vassalView({ ...overlord, vassalSince: me.vassalSince }) : null,
      vassals: worldCities.filter((c) => c.overlordCityId === cityId).map(vassalView),
      outgoing: await this.views(outgoing, houseId),
      incoming: (await this.views(incoming, houseId)).map((c) => ({ ...c, defense })),
      history: await this.views(history, houseId),
      grudges: await grudgesOf(this.db, houseId),
      grudgeBonus: BALANCE.exile.grudgeBonus,
    };
  }

  /** The log of a siege the viewer's city took part in, with the besieged city for the replay. */
  async getSiege(campaignId: string, viewerCityId: string, houseId: string): Promise<SiegeView | null> {
    const row = await campaignById(this.db, campaignId);
    if (!row || !row.log || (row.cityId !== viewerCityId && row.targetCityId !== viewerCityId)) return null;
    const [campaign] = await this.views([row], houseId);
    const city = await this.game.getCity(row.targetCityId);
    if (!campaign || !city) return null;
    return { campaign, city, log: row.log, winner: row.log.winner };
  }

  async changeRetinue(houseId: string, request: RetinueRequest): Promise<ServiceResult<HouseView>> {
    const now = this.clock.now();
    const outcome = await this.db.transaction(async (tx) => {
      const loaded = await lockHouse(tx, houseId);
      if (!loaded) return { ok: false as const, error: "not_found" as const };
      const result =
        request.action === "recruit" ? recruit(loaded.state, request.men, now) : dismiss(loaded.state, request.men, now);
      if (!result.ok) return result;
      await saveHouse(tx, loaded.row, result.value);
      return { ok: true as const, value: { view: toHouseView(loaded.row, result.value, now), cityId: loaded.row.cityId } };
    });
    if (!outcome.ok) return outcome;
    this.publish({ cityId: outcome.value.cityId, city: ["war", "treasury"], houses: [houseId] });
    return { ok: true, value: outcome.value.view };
  }

  async setDefense(houseId: string, request: DefenseRequest): Promise<ServiceResult<HouseView>> {
    const now = this.clock.now();
    const outcome = await this.db.transaction(async (tx) => {
      const loaded = await lockHouse(tx, houseId);
      if (!loaded) return { ok: false as const, error: "not_found" as const };
      await tx.update(houses).set({ defensePost: request.post, sortie: request.sortie }).where(eq(houses.id, houseId));
      const row = { ...loaded.row, defensePost: request.post, sortie: request.sortie };
      return { ok: true as const, value: { view: toHouseView(row, loaded.state, now), cityId: row.cityId } };
    });
    if (!outcome.ok) return outcome;
    this.publish({ cityId: outcome.value.cityId, city: ["war"], houses: [houseId] });
    return { ok: true, value: outcome.value.view };
  }

  /** Pledges men of the retinue to a mustering campaign of the house's city; they leave when it sets out. */
  async contribute(houseId: string, campaignId: string, men: number): Promise<ServiceResult<{ men: number }>> {
    const outcome = await this.db.transaction(async (tx) => {
      const loaded = await lockHouse(tx, houseId);
      if (!loaded) return { ok: false as const, error: "not_found" as const };
      const campaign = await campaignById(tx, campaignId);
      if (!campaign || campaign.cityId !== loaded.row.cityId) return { ok: false as const, error: "not_found" as const };
      if (campaign.status !== "mustering") return { ok: false as const, error: "campaign_closed" as const };
      if (men > loaded.state.retinue) return { ok: false as const, error: "not_enough_men" as const };

      const where = and(eq(campaignContributions.campaignId, campaignId), eq(campaignContributions.houseId, houseId));
      if (men === 0) {
        await tx.delete(campaignContributions).where(where);
      } else {
        await tx
          .insert(campaignContributions)
          .values({ worldId: campaign.worldId, campaignId, houseId, men })
          .onConflictDoUpdate({ target: [campaignContributions.campaignId, campaignContributions.houseId], set: { men } });
      }
      return { ok: true as const, value: { cityId: loaded.row.cityId } };
    });
    if (!outcome.ok) return outcome;
    this.publish({ cityId: outcome.value.cityId, city: ["war"] });
    return { ok: true, value: { men } };
  }
}

