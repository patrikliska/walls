import {
  BALANCE,
  credit,
  everyoneVoted,
  fortificationCost,
  fortificationTime,
  payFromTreasury,
  quorumFor,
  settle,
  sharedBuildingCost,
  sharedBuildingTime,
  tally,
  validateTaxRate,
  voteDuration,
  withResources,
  type CouncilError,
  type FortificationTarget,
  type GateSide,
  type ProposalAction,
  type ResourceId,
  type SharedBuildingType,
  type VoteChoice,
} from "@hradby/rules";
import type { CouncilView, ProposalView } from "@hradby/shared";
import { TransactionRollbackError, and, count, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import type { Clock } from "../clock.ts";
import type { Db, Tx } from "../db/client.ts";
import { buildings, cities, houses, plots, proposals, votes } from "../db/schema.ts";
import { scheduleEvent, type EventHandlers } from "../events/queue.ts";
import type { Change } from "../live/hub.ts";
import { flushTreasury, loadHouse, lockCity, saveHouse, type CityRow } from "./repository.ts";
import type { ServiceResult } from "./service.ts";
import { acceptPeace, isUnderSiege, startCampaign, validateCampaign, validatePeace } from "./war.ts";
import { executeAlliance, validateAlliance } from "./world.ts";

export const PROPOSAL_CLOSE = "proposal_close";
export const SHARED_CONSTRUCTION_COMPLETE = "shared_construction_complete";
export const FORTIFICATION_COMPLETE = "fortification_complete";

const RECENT_PROPOSALS = 10;

type ProposalRow = typeof proposals.$inferSelect;
/** `cities`: other cities to notify (alliances). */
type Outcome = { ok: true; scheduled?: number; houses?: string[]; cities?: string[] } | { ok: false; error: CouncilError };

async function houseInCity(tx: Tx, houseId: string, cityId: string): Promise<boolean> {
  const [row] = await tx.select({ id: houses.id }).from(houses).where(and(eq(houses.id, houseId), eq(houses.cityId, cityId)));
  return !!row;
}

async function freePlot(tx: Tx, plotId: string, cityId: string) {
  const [plot] = await tx.select().from(plots).where(and(eq(plots.id, plotId), eq(plots.cityId, cityId)));
  if (!plot || plot.ownerHouseId !== null || plot.npcHouseId !== null) return null;
  const [occupied] = await tx.select({ id: buildings.id }).from(buildings).where(eq(buildings.plotId, plotId));
  return occupied ? null : plot;
}

/** True when the city can start another shared construction. */
async function sharedSlotFree(tx: Tx, city: CityRow): Promise<boolean> {
  const [busy] = await tx
    .select({ n: count() })
    .from(buildings)
    .where(
      and(eq(buildings.cityId, city.id), isNull(buildings.houseId), isNull(buildings.npcHouseId), ne(buildings.status, "active")),
    );
  return (busy?.n ?? 0) + (city.fortificationWork ? 1 : 0) < BALANCE.council.constructionSlots;
}

function fortificationLevel(city: CityRow, target: FortificationTarget): number {
  return target === "walls" ? city.wallsLevel : city.gateLevels[target];
}

/** What a proposal would take from the treasury if it passed now, or null if nothing. */
async function costOf(db: Db | Tx, action: ProposalAction, city: CityRow): Promise<Record<ResourceId, number> | null> {
  switch (action.type) {
    case "build_shared":
      return sharedBuildingCost(action.buildingType, 1);
    case "upgrade_shared": {
      const [b] = await db.select().from(buildings).where(eq(buildings.id, action.buildingId));
      return b ? sharedBuildingCost(b.type as SharedBuildingType, b.level + 1) : null;
    }
    case "upgrade_fortification":
      return fortificationCost(action.target, fortificationLevel(city, action.target) + 1);
    case "grant_resources":
      return withResources(action.resources);
    default:
      return null;
  }
}

/** Checks that make a proposal pointless from the start (the treasury is checked only when it passes). */
async function validateProposal(
  tx: Tx,
  action: ProposalAction,
  city: CityRow,
  now: number,
): Promise<CouncilError | "not_found" | null> {
  switch (action.type) {
    case "build_shared":
      return (await freePlot(tx, action.plotId, city.id)) ? null : "plot_not_free";
    case "upgrade_shared": {
      const [b] = await tx.select().from(buildings).where(and(eq(buildings.id, action.buildingId), eq(buildings.cityId, city.id)));
      // Shared buildings belong to nobody: neither a house nor an NPC house.
      if (!b || b.houseId !== null || b.npcHouseId !== null) return "not_found";
      return b.level >= BALANCE.levels.max ? "max_level" : null;
    }
    case "upgrade_fortification":
      return fortificationLevel(city, action.target) >= BALANCE.fortifications.maxLevel ? "max_level" : null;
    case "set_tax":
      return validateTaxRate(action.rate);
    case "grant_plot":
      if (!(await houseInCity(tx, action.houseId, city.id))) return "house_not_in_city";
      return (await freePlot(tx, action.plotId, city.id)) ? null : "plot_not_free";
    case "grant_resources":
      if (!(await houseInCity(tx, action.houseId, city.id))) return "house_not_in_city";
      return Object.values(action.resources).some((n) => (n ?? 0) > 0) ? null : "nothing_to_grant";
    case "campaign":
      return validateCampaign(tx, city, action, now);
    case "accept_peace":
      return validatePeace(tx, city, action);
    case "alliance":
    case "end_alliance":
      return validateAlliance(tx, city, action);
  }
}

/** Pays a cost from the treasury after moving every house's tax into it. */
async function spend(tx: Tx, cityId: string, cost: Record<ResourceId, number>, now: number): Promise<CouncilError | null> {
  const city = await flushTreasury(tx, cityId, now);
  const paid = payFromTreasury(withResources(city.treasury), cost);
  if (!paid.ok) return paid.error as CouncilError;
  await tx.update(cities).set({ treasury: paid.value }).where(eq(cities.id, cityId));
  return null;
}

/** Carries out a passed proposal. The city lock is held. */
async function execute(tx: Tx, proposal: ProposalRow, city: CityRow, now: number): Promise<Outcome> {
  const invalid = await validateProposal(tx, proposal.action, city, now);
  if (invalid) return { ok: false, error: invalid === "not_found" ? "plot_not_free" : invalid };
  const action = proposal.action;

  switch (action.type) {
    case "build_shared":
    case "upgrade_shared":
    case "upgrade_fortification": {
      if (!(await sharedSlotFree(tx, city))) return { ok: false, error: "no_shared_slot" };
      const cost = await costOf(tx, action, city);
      if (cost) {
        const error = await spend(tx, city.id, cost, now);
        if (error) return { ok: false, error };
      }
      if (action.type === "build_shared") {
        const completesAt = now + sharedBuildingTime(action.buildingType, 1);
        const [b] = await tx
          .insert(buildings)
          .values({
            id: crypto.randomUUID(),
            worldId: city.worldId,
            cityId: city.id,
            houseId: null,
            plotId: action.plotId,
            type: action.buildingType,
            level: 0,
            status: "constructing",
            completesAt: new Date(completesAt),
            workOrder: 0,
          })
          .returning({ id: buildings.id });
        await scheduleEvent(tx, {
          worldId: city.worldId,
          type: SHARED_CONSTRUCTION_COMPLETE,
          dueAt: completesAt,
          payload: { buildingId: b?.id },
        });
        return { ok: true, scheduled: completesAt };
      }
      if (action.type === "upgrade_shared") {
        const [b] = await tx.select().from(buildings).where(eq(buildings.id, action.buildingId));
        if (!b || b.status !== "active") return { ok: false, error: "shared_building_busy" };
        const completesAt = now + sharedBuildingTime(b.type as SharedBuildingType, b.level + 1);
        await tx.update(buildings).set({ status: "upgrading", completesAt: new Date(completesAt) }).where(eq(buildings.id, b.id));
        await scheduleEvent(tx, {
          worldId: city.worldId,
          type: SHARED_CONSTRUCTION_COMPLETE,
          dueAt: completesAt,
          payload: { buildingId: b.id },
        });
        return { ok: true, scheduled: completesAt };
      }
      const completesAt = now + fortificationTime(action.target, fortificationLevel(city, action.target) + 1);
      await tx.update(cities).set({ fortificationWork: { target: action.target, completesAt } }).where(eq(cities.id, city.id));
      await scheduleEvent(tx, {
        worldId: city.worldId,
        type: FORTIFICATION_COMPLETE,
        dueAt: completesAt,
        payload: { cityId: city.id, target: action.target },
      });
      return { ok: true, scheduled: completesAt };
    }

    case "set_tax":
      // Houses are settled at the old rate up to now; the new rate applies from now on.
      await flushTreasury(tx, city.id, now);
      await tx.update(cities).set({ taxRate: action.rate }).where(eq(cities.id, city.id));
      return { ok: true };

    case "grant_plot":
      await tx.update(plots).set({ ownerHouseId: action.houseId }).where(eq(plots.id, action.plotId));
      return { ok: true, houses: [action.houseId] };

    case "grant_resources": {
      const error = await spend(tx, city.id, withResources(action.resources), now);
      if (error) return { ok: false, error };
      const loaded = await loadHouse(tx, action.houseId, true);
      if (!loaded) return { ok: false, error: "house_not_in_city" };
      await saveHouse(tx, loaded.row, credit(settle(loaded.state, now), action.resources));
      return { ok: true, houses: [action.houseId] };
    }

    case "campaign":
      return { ok: true, scheduled: await startCampaign(tx, city, action, now) };

    case "accept_peace":
      return { ok: true, scheduled: await acceptPeace(tx, city, action, now) };

    case "alliance":
    case "end_alliance":
      return { ok: true, cities: await executeAlliance(tx, city, action, now) };
  }
}

/**
 * Counts the votes of an open proposal and, if it passed, carries it out. The city lock is held.
 * Returns the changes to publish, or null when the proposal was already closed.
 */
async function resolve(
  tx: Tx,
  proposalId: string,
  now: number,
  onScheduled: (dueAt: number) => void,
): Promise<Change[] | null> {
  const [proposal] = await tx.select().from(proposals).where(eq(proposals.id, proposalId)).for("update");
  if (!proposal || proposal.status !== "open") return null;
  const [city] = await tx.select().from(cities).where(eq(cities.id, proposal.cityId));
  if (!city) throw new Error(`City ${proposal.cityId} missing`);

  const cast = await tx.select({ choice: votes.choice }).from(votes).where(eq(votes.proposalId, proposalId));
  const [houseCount] = await tx.select({ n: count() }).from(houses).where(eq(houses.cityId, city.id));
  const result = tally(cast, houseCount?.n ?? 0);

  let status: ProposalRow["status"] = "rejected";
  let failure: CouncilError | null = null;
  let touched: string[] = [];
  let others: string[] = [];
  if (result.passed) {
    // Carry it out in a savepoint so a failure leaves nothing half done.
    const holder: { outcome: Outcome | null } = { outcome: null };
    try {
      await tx.transaction(async (inner) => {
        holder.outcome = await execute(inner, proposal, city, now);
        if (!holder.outcome.ok) inner.rollback();
      });
    } catch (error) {
      if (!(error instanceof TransactionRollbackError)) throw error;
    }
    const outcome = holder.outcome;
    if (outcome?.ok) {
      status = "passed";
      if (outcome.scheduled !== undefined) onScheduled(outcome.scheduled);
      touched = outcome.houses ?? [];
      others = outcome.cities ?? [];
    } else {
      status = "failed";
      failure = outcome?.error ?? null;
    }
  }

  await tx
    .update(proposals)
    .set({ status, yes: result.yes, no: result.no, failure, resolvedAt: new Date(now) })
    .where(eq(proposals.id, proposalId));
  return [
    {
      cityId: city.id,
      city: status === "passed" ? ["council", "city", "treasury", "house", "war", "region"] : ["council"],
      houses: touched,
    },
    ...others.map((cityId) => ({ cityId, city: ["region", "war"] }) satisfies Change),
  ];
}

export function councilEventHandlers(onScheduled: (dueAt: number) => void = () => {}): EventHandlers {
  return {
    [PROPOSAL_CLOSE]: async (tx, event) => {
      const { proposalId, cityId } = event.payload as { proposalId: string; cityId: string };
      await lockCity(tx, cityId);
      return (await resolve(tx, proposalId, event.dueAt.getTime(), onScheduled)) ?? undefined;
    },
    [SHARED_CONSTRUCTION_COMPLETE]: async (tx, event) => {
      const { buildingId } = event.payload as { buildingId: string };
      const [b] = await tx.select().from(buildings).where(eq(buildings.id, buildingId));
      // A siege may have razed the building meanwhile; then there is nothing to finish.
      if (!b) return;
      await lockCity(tx, b.cityId);
      if (b.status !== "active") {
        await tx.update(buildings).set({ level: b.level + 1, status: "active", completesAt: null }).where(eq(buildings.id, b.id));
      }
      return { cityId: b.cityId, city: ["city", "council"] };
    },
    [FORTIFICATION_COMPLETE]: async (tx, event) => {
      const { cityId, target } = event.payload as { cityId: string; target: FortificationTarget };
      const city = await lockCity(tx, cityId);
      if (!city) throw new Error(`City ${cityId} missing`);
      const update =
        target === "walls"
          ? { wallsLevel: city.wallsLevel + 1 }
          : { gateLevels: { ...city.gateLevels, [target]: city.gateLevels[target as GateSide] + 1 } };
      await tx.update(cities).set({ ...update, fortificationWork: null }).where(eq(cities.id, cityId));
      return { cityId, city: ["city", "council"] };
    },
  };
}

export class CouncilService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly publish: (change: Change) => void = () => {},
    private readonly onScheduled: (dueAt: number) => void = () => {},
  ) {}

  async getCouncil(cityId: string, houseId: string): Promise<CouncilView> {
    const [city] = await this.db.select().from(cities).where(eq(cities.id, cityId));
    if (!city) throw new Error(`City ${cityId} missing`);
    const [houseCount] = await this.db.select({ n: count() }).from(houses).where(eq(houses.cityId, cityId));
    const [open, recent] = await Promise.all([
      this.db.select().from(proposals).where(and(eq(proposals.cityId, cityId), eq(proposals.status, "open"))).orderBy(proposals.closesAt),
      this.db
        .select()
        .from(proposals)
        .where(and(eq(proposals.cityId, cityId), ne(proposals.status, "open")))
        .orderBy(desc(proposals.resolvedAt), desc(proposals.createdAt), desc(proposals.id))
        .limit(RECENT_PROPOSALS),
    ]);
    const all = [...open, ...recent];
    const ids = all.map((p) => p.id);
    const voteRows = ids.length ? await this.db.select().from(votes).where(inArray(votes.proposalId, ids)) : [];
    const proposerRows = all.length
      ? await this.db
          .select({ id: houses.id, name: houses.name })
          .from(houses)
          .where(inArray(houses.id, [...new Set(all.map((p) => p.proposerHouseId))]))
      : [];

    const view = async (p: ProposalRow): Promise<ProposalView> => {
      const mine = voteRows.filter((v) => v.proposalId === p.id);
      return {
        id: p.id,
        proposer: proposerRows.find((h) => h.id === p.proposerHouseId) ?? { id: p.proposerHouseId, name: "" },
        action: p.action,
        status: p.status,
        createdAt: p.createdAt.getTime(),
        closesAt: p.closesAt.getTime(),
        resolvedAt: p.resolvedAt?.getTime() ?? null,
        yes: p.status === "open" ? mine.filter((v) => v.choice === "yes").length : (p.yes ?? 0),
        no: p.status === "open" ? mine.filter((v) => v.choice === "no").length : (p.no ?? 0),
        myVote: mine.find((v) => v.houseId === houseId)?.choice ?? null,
        failure: (p.failure as CouncilError | null) ?? null,
        cost: await costOf(this.db, p.action, city),
      };
    };

    const n = houseCount?.n ?? 0;
    return {
      cityId,
      houseCount: n,
      quorum: quorumFor(n),
      open: await Promise.all(open.map(view)),
      recent: await Promise.all(recent.map(view)),
    };
  }

  async propose(houseId: string, action: ProposalAction): Promise<ServiceResult<{ id: string }>> {
    const now = this.clock.now();
    const outcome = await this.db.transaction(async (tx) => {
      const [house] = await tx.select().from(houses).where(eq(houses.id, houseId));
      if (!house) return { ok: false as const, error: "not_found" as const };
      const city = await lockCity(tx, house.cityId);
      if (!city) return { ok: false as const, error: "not_found" as const };

      const [mine] = await tx
        .select({ n: count() })
        .from(proposals)
        .where(and(eq(proposals.proposerHouseId, houseId), eq(proposals.status, "open")));
      if ((mine?.n ?? 0) >= BALANCE.council.maxOpenProposalsPerHouse) return { ok: false as const, error: "too_many_proposals" as const };
      const invalid = await validateProposal(tx, action, city, now);
      if (invalid) return { ok: false as const, error: invalid };

      const closesAt = now + voteDuration(await isUnderSiege(tx, city.id));
      const [row] = await tx
        .insert(proposals)
        .values({
          worldId: city.worldId,
          cityId: city.id,
          proposerHouseId: houseId,
          type: action.type,
          action,
          status: "open",
          closesAt: new Date(closesAt),
          createdAt: new Date(now),
        })
        .returning({ id: proposals.id });
      if (!row) throw new Error("Proposal insert returned nothing");
      await scheduleEvent(tx, { worldId: city.worldId, type: PROPOSAL_CLOSE, dueAt: closesAt, payload: { proposalId: row.id, cityId: city.id } });
      return { ok: true as const, value: { id: row.id, cityId: city.id, closesAt } };
    });

    if (!outcome.ok) return outcome;
    this.onScheduled(outcome.value.closesAt);
    this.publish({ cityId: outcome.value.cityId, city: ["council"] });
    return { ok: true, value: { id: outcome.value.id } };
  }

  async vote(houseId: string, proposalId: string, choice: VoteChoice): Promise<ServiceResult<{ resolved: boolean }>> {
    const now = this.clock.now();
    const outcome = await this.db.transaction(async (tx) => {
      const [house] = await tx.select().from(houses).where(eq(houses.id, houseId));
      if (!house) return { ok: false as const, error: "not_found" as const };
      await lockCity(tx, house.cityId);
      const [proposal] = await tx.select().from(proposals).where(eq(proposals.id, proposalId));
      if (!proposal || proposal.cityId !== house.cityId) return { ok: false as const, error: "not_found" as const };
      if (proposal.status !== "open" || proposal.closesAt.getTime() <= now) {
        return { ok: false as const, error: "proposal_closed" as const };
      }

      await tx
        .insert(votes)
        .values({ worldId: proposal.worldId, proposalId, houseId, choice, castAt: new Date(now) })
        .onConflictDoUpdate({ target: [votes.proposalId, votes.houseId], set: { choice, castAt: new Date(now) } });

      const [cast] = await tx.select({ n: count() }).from(votes).where(eq(votes.proposalId, proposalId));
      const [houseCount] = await tx.select({ n: count() }).from(houses).where(eq(houses.cityId, house.cityId));
      const change = everyoneVoted(cast?.n ?? 0, houseCount?.n ?? 0)
        ? await resolve(tx, proposalId, now, this.onScheduled)
        : null;
      return { ok: true as const, value: { cityId: house.cityId, change } };
    });

    if (!outcome.ok) return outcome;
    for (const change of outcome.value.change ?? [{ cityId: outcome.value.cityId, city: ["council"] }]) this.publish(change);
    return { ok: true, value: { resolved: outcome.value.change !== null } };
  }
}
