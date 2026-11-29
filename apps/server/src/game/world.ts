import {
  canWage,
  protectedUntil,
  rankCities,
  rankHouses,
  regionSites,
  settle,
  sitePosition,
  type CouncilError,
  type HouseContribution,
  type ProposalAction,
} from "@hradby/rules";
import type { AllianceView, RegionView, SeasonView } from "@hradby/shared";
import { and, count, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import type { Clock } from "../clock.ts";
import type { Db, DbOrTx, Tx } from "../db/client.ts";
import { alliances, campaignContributions, campaigns, cities, houses, scheduledEvents, worlds } from "../db/schema.ts";
import type { EventHandlers } from "../events/queue.ts";
import type { Change } from "../live/hub.ts";
import { flushTreasury, loadCityHouses, lockCities, type CityRow } from "./repository.ts";
import { SEASON_END, createSeasonWorld } from "./setup.ts";

// ---- Alliances (the caller holds the proposing city's lock)

type AllianceRow = typeof alliances.$inferSelect;

/** The alliance rows between two cities, in either direction. */
async function allianceRows(db: DbOrTx, a: string, b: string): Promise<AllianceRow[]> {
  return db
    .select()
    .from(alliances)
    .where(
      or(
        and(eq(alliances.cityId, a), eq(alliances.otherCityId, b)),
        and(eq(alliances.cityId, b), eq(alliances.otherCityId, a)),
      ),
    );
}

export async function areAllies(db: DbOrTx, a: string, b: string): Promise<boolean> {
  return (await allianceRows(db, a, b)).some((r) => r.status === "active");
}

export async function validateAlliance(
  tx: Tx,
  city: CityRow,
  action: Extract<ProposalAction, { type: "alliance" | "end_alliance" }>,
): Promise<CouncilError | "not_found" | null> {
  if (action.cityId === city.id) return "same_city";
  const [other] = await tx.select({ worldId: cities.worldId }).from(cities).where(eq(cities.id, action.cityId));
  if (!other || other.worldId !== city.worldId) return "not_found";
  const rows = await allianceRows(tx, city.id, action.cityId);
  if (action.type === "end_alliance") return rows.some((r) => r.status === "active") ? null : "not_allied";
  if (rows.some((r) => r.status === "active")) return "already_allied";
  if (rows.some((r) => r.cityId === city.id)) return "alliance_offered";
  return null;
}

/** Accepts the other city's offer if there is one, otherwise makes an offer. Returns the cities to notify. */
export async function executeAlliance(
  tx: Tx,
  city: CityRow,
  action: Extract<ProposalAction, { type: "alliance" | "end_alliance" }>,
  now: number,
): Promise<string[]> {
  if (action.type === "end_alliance") {
    for (const r of await allianceRows(tx, city.id, action.cityId)) {
      await tx.delete(alliances).where(and(eq(alliances.cityId, r.cityId), eq(alliances.otherCityId, r.otherCityId)));
    }
    return [action.cityId];
  }
  const offer = (await allianceRows(tx, city.id, action.cityId)).find((r) => r.cityId === action.cityId);
  if (offer) {
    await tx
      .update(alliances)
      .set({ status: "active" })
      .where(and(eq(alliances.cityId, offer.cityId), eq(alliances.otherCityId, offer.otherCityId)));
  } else {
    await tx
      .insert(alliances)
      .values({ worldId: city.worldId, cityId: city.id, otherCityId: action.cityId, status: "offered", createdAt: new Date(now) });
  }
  return [action.cityId];
}

// ---- The end of a season

export function seasonEventHandlers(onScheduled: (dueAt: number) => void = () => {}): EventHandlers {
  return {
    /** Writes the final ranking, stops what is still pending in the old world and starts the next one. */
    [SEASON_END]: async (tx, event) => {
      const { worldId } = event.payload as { worldId: string };
      const now = event.dueAt.getTime();
      const [world] = await tx.select().from(worlds).where(eq(worlds.id, worldId)).for("no key update");
      if (!world || world.status !== "running") return;

      const cityRows = await tx.select().from(cities).where(eq(cities.worldId, worldId));
      await lockCities(
        tx,
        cityRows.map((c) => c.id),
      );
      // Settle every house, so production counts up to the very end.
      for (const c of cityRows) await flushTreasury(tx, c.id, now);
      const houseRows = await tx.select().from(houses).where(eq(houses.worldId, worldId));
      const contributions = (cityId: string): HouseContribution[] =>
        houseRows
          .filter((h) => h.cityId === cityId)
          .map((h) => ({ id: h.id, name: h.name, produced: h.produced, battle: h.battle }));

      const ranked = rankCities(
        cityRows.map((c) => ({
          id: c.id,
          name: c.name,
          site: c.site,
          vassals: cityRows.filter((v) => v.overlordCityId === c.id).length,
          houses: contributions(c.id),
        })),
      );
      await tx
        .update(worlds)
        .set({
          status: "ended",
          results: {
            endedAt: now,
            cities: ranked,
            houses: Object.fromEntries(cityRows.map((c) => [c.id, rankHouses(contributions(c.id))])),
          },
        })
        .where(eq(worlds.id, worldId));
      // Worlds are independent: nothing more happens in the old one.
      await tx
        .update(scheduledEvents)
        .set({ status: "cancelled", processedAt: new Date(now), lastError: "season over" })
        .where(and(eq(scheduledEvents.worldId, worldId), eq(scheduledEvents.status, "pending"), ne(scheduledEvents.id, event.id)));

      const [{ n } = { n: 0 }] = await tx.select({ n: count() }).from(worlds);
      const next = await createSeasonWorld(tx, `Svět ${n + 1}`, now);
      onScheduled(next.endsAt);
      return cityRows.map((c) => ({ cityId: c.id, city: ["season"] }) satisfies Change);
    },
  };
}

// ---- Reads

export class WorldService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  /** The regional map: sites, cities, armies on the move and, for a player with a house, their city's alliances. */
  async getRegion(worldId: string, myCityId: string | null): Promise<RegionView> {
    const cityRows = await this.db.select().from(cities).where(eq(cities.worldId, worldId)).orderBy(cities.site);
    const houseCounts = await this.db
      .select({ cityId: houses.cityId, n: count() })
      .from(houses)
      .where(eq(houses.worldId, worldId))
      .groupBy(houses.cityId);
    const moving = await this.db
      .select()
      .from(campaigns)
      .where(and(eq(campaigns.worldId, worldId), inArray(campaigns.status, ["marching", "besieging", "returning"])));
    // The last siege of every city, for the protection that follows it (see lastSiegeAt).
    const sieges = await this.db
      .select({ cityId: campaigns.targetCityId, at: sql<Date | null>`max(${campaigns.assaultAt})` })
      .from(campaigns)
      .where(and(eq(campaigns.worldId, worldId), inArray(campaigns.status, ["returning", "done"])))
      .groupBy(campaigns.targetCityId);
    const lastSiege = (cityId: string) => {
      const at = sieges.find((s) => s.cityId === cityId)?.at;
      return at ? new Date(at).getTime() : null;
    };
    const men = moving.length
      ? await this.db
          .select()
          .from(campaignContributions)
          .where(
            inArray(
              campaignContributions.campaignId,
              moving.map((c) => c.id),
            ),
          )
      : [];

    let allianceViews: AllianceView[] = [];
    if (myCityId) {
      const rows = await this.db
        .select()
        .from(alliances)
        .where(or(eq(alliances.cityId, myCityId), eq(alliances.otherCityId, myCityId)));
      allianceViews = rows.map((r) => ({
        cityId: r.cityId === myCityId ? r.otherCityId : r.cityId,
        status: r.status === "active" ? "active" : r.cityId === myCityId ? "offered_by_us" : "offered_to_us",
      }));
    }

    return {
      sites: regionSites().map((p, site) => ({ site, ...p })),
      cities: cityRows.map((c) => ({
        id: c.id,
        name: c.name,
        site: c.site,
        ...sitePosition(c.site),
        houseCount: houseCounts.find((h) => h.cityId === c.id)?.n ?? 0,
        overlordCityId: c.overlordCityId,
        protectedUntil: protectedUntil(c.foundedAt?.getTime() ?? null, lastSiege(c.id)),
        camp: c.campOfCityId !== null,
        walls: c.wallsLevel,
        outOfWar: !canWage(houseCounts.find((h) => h.cityId === c.id)?.n ?? 0),
      })),
      armies: moving.map((c) => ({
        campaignId: c.id,
        fromCityId: c.cityId,
        toCityId: c.targetCityId,
        status: c.status as "marching" | "besieging" | "returning",
        departsAt: c.departsAt.getTime(),
        arrivesAt: c.arrivesAt?.getTime() ?? null,
        returnsAt: c.returnsAt?.getTime() ?? null,
        men: men.filter((m) => m.campaignId === c.id).reduce((total, m) => total + (c.status === "returning" ? (m.survivors ?? m.men) : m.men), 0),
      })),
      myCityId,
      alliances: allianceViews,
    };
  }

  /** The season: when it ends, the ranking as it stands now and the final results of the season before. */
  async getSeason(worldId: string, myCityId: string | null): Promise<SeasonView> {
    const now = this.clock.now();
    const [world] = await this.db.select().from(worlds).where(eq(worlds.id, worldId));
    if (!world) throw new Error(`World ${worldId} missing`);
    const cityRows = await this.db.select().from(cities).where(eq(cities.worldId, worldId));

    const contributions = new Map<string, HouseContribution[]>();
    for (const city of cityRows) {
      const loaded = await loadCityHouses(this.db, city);
      contributions.set(
        city.id,
        loaded.map(({ row, state }) => ({
          id: row.id,
          name: row.name,
          // Production counted up to now, as if the house were settled.
          produced: settle(state, Math.max(now, state.settledAt)).produced,
          battle: row.battle,
        })),
      );
    }
    const [previous] = await this.db
      .select()
      .from(worlds)
      .where(and(ne(worlds.id, worldId), eq(worlds.status, "ended")))
      .orderBy(desc(worlds.createdAt))
      .limit(1);

    return {
      world: { id: world.id, name: world.name, startsAt: world.startsAt.getTime(), endsAt: world.endsAt.getTime() },
      cities: rankCities(
        cityRows.map((c) => ({
          id: c.id,
          name: c.name,
          site: c.site,
          vassals: cityRows.filter((v) => v.overlordCityId === c.id).length,
          houses: contributions.get(c.id) ?? [],
        })),
      ),
      houses: myCityId ? rankHouses(contributions.get(myCityId) ?? []) : [],
      previous: previous?.results
        ? { name: previous.name, endedAt: previous.results.endedAt, cities: previous.results.cities }
        : null,
    };
  }
}
