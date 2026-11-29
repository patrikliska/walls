/**
 * Exile, camps and the grudge (M8) in the database. A passed exile is carried out by an event, because it touches
 * two cities and may found a new one: the event locks the world first, then both cities in id order, like every
 * other transaction that founds a city or touches two.
 */
import {
  BALANCE,
  cancelOrder,
  exileStores,
  grudgeMorale,
  isCamp,
  nearestFreeSite,
  settle,
  validateExile,
  type CouncilError,
  type ProposalAction,
} from "@hradby/rules";
import type { GrudgeView } from "@hradby/shared";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { DbOrTx, Tx } from "../db/client.ts";
import {
  buildings,
  campaignContributions,
  campaigns,
  cities,
  grudges,
  houses,
  loans,
  marketOrders,
  plots,
  proposals,
  votes,
} from "../db/schema.ts";
import { scheduleEvent, type EventHandlers } from "../events/queue.ts";
import type { Change } from "../live/hub.ts";
import { forfeitLoan } from "./debts.ts";
import { sellAllShares } from "./influence.ts";
import { activeLord } from "./lord.ts";
import { loadInfluence } from "./npc.ts";
import { loadHouse, lockCities, lockCity, saveHouse, type CityRow } from "./repository.ts";
import { createCity, lockWorld, moveHouse } from "./setup.ts";

export const EXILE_HOUSE = "exile_house";

interface ExilePayload {
  houseId: string;
  fromCityId: string;
  proposalId: string;
}

type ExileAction = Extract<ProposalAction, { type: "exile" }>;

/** Checks an exile proposal: another house of the city that is not its ruling lord. The city lock is held. */
export async function validateExileProposal(
  tx: Tx,
  city: CityRow,
  action: ExileAction,
  now: number,
  proposerHouseId: string | null,
): Promise<CouncilError | null> {
  const [target] = await tx.select({ cityId: houses.cityId }).from(houses).where(eq(houses.id, action.houseId));
  const { influence } = await loadInfluence(tx, city.id, now);
  return validateExile(
    { inCity: target?.cityId === city.id, isLord: activeLord(city, influence) === action.houseId },
    proposerHouseId === action.houseId,
  );
}

/** A passed exile: fails at once while the house's men are away, otherwise the event carries it out now. */
export async function scheduleExile(
  tx: Tx,
  city: CityRow,
  action: ExileAction,
  proposalId: string,
  now: number,
): Promise<CouncilError | number> {
  const [house] = await tx.select({ away: houses.retinueAway }).from(houses).where(eq(houses.id, action.houseId));
  if (!house) return "house_not_in_city";
  if (house.away > 0) return "house_away";
  await scheduleEvent(tx, {
    worldId: city.worldId,
    type: EXILE_HOUSE,
    dueAt: now,
    payload: { houseId: action.houseId, fromCityId: city.id, proposalId } satisfies ExilePayload,
  });
  return now;
}

/** A name for a new camp: "Tábor Vydrů" for "Rod Vydrů", unique within the world. */
async function campName(db: DbOrTx, worldId: string, houseName: string): Promise<string> {
  const stem = houseName.replace(/^Rod\s+/u, "").trim() || houseName;
  const taken = new Set(
    (await db.select({ name: cities.name }).from(cities).where(eq(cities.worldId, worldId))).map((c) => c.name.toLowerCase()),
  );
  const base = `Tábor ${stem}`.slice(0, BALANCE.world.cityNameMaxLength);
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base.slice(0, BALANCE.world.cityNameMaxLength - 3)} ${n}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/** The camp of earlier exiles from `fromCityId` that is still a camp with room, if any. */
async function openCamp(db: DbOrTx, fromCityId: string): Promise<CityRow | null> {
  const rows = await db
    .select()
    .from(cities)
    .where(and(eq(cities.campOfCityId, fromCityId), eq(cities.wallsLevel, BALANCE.camp.wallsLevel)))
    .orderBy(asc(cities.createdAt));
  for (const row of rows) {
    const residents = await db.select({ id: houses.id }).from(houses).where(eq(houses.cityId, row.id));
    if (residents.length < BALANCE.city.maxHouses) return row;
  }
  return null;
}

async function failProposal(tx: Tx, proposalId: string, failure: CouncilError): Promise<void> {
  await tx.update(proposals).set({ status: "failed", failure }).where(eq(proposals.id, proposalId));
}

/**
 * Everything the house leaves behind in its city: its loans settled (owed ones forfeited, lent ones void), its
 * shares sold back, its orders, offers, pledges, votes and proposals withdrawn, its buildings torn down and its
 * plots returned to the city. Returns the stores and men it takes along. Both locks are held.
 */
async function leaveCity(tx: Tx, city: CityRow, houseId: string, now: number) {
  const houseLoans = await tx
    .select()
    .from(loans)
    .where(and(eq(loans.cityId, city.id), inArray(loans.status, ["open", "active"])));
  const touched = new Set<string>();
  for (const loan of houseLoans) {
    if (loan.borrowerHouseId === houseId && loan.status === "active") {
      for (const id of await forfeitLoan(tx, loan, now)) touched.add(id);
    } else if (loan.borrowerHouseId === houseId) {
      await tx.update(loans).set({ status: "withdrawn", closedAt: new Date(now) }).where(eq(loans.id, loan.id));
    } else if (loan.lenderHouseId === houseId) {
      await tx.update(loans).set({ status: "void", closedAt: new Date(now) }).where(eq(loans.id, loan.id));
      touched.add(loan.borrowerHouseId);
    }
  }

  const loaded = await loadHouse(tx, houseId, true);
  if (!loaded) throw new Error(`House ${houseId} missing`);
  let state = await sellAllShares(tx, city, houseId, settle(loaded.state, now), now);
  const orders = await tx
    .select()
    .from(marketOrders)
    .where(and(eq(marketOrders.houseId, houseId), eq(marketOrders.status, "open")));
  for (const o of orders) {
    state = cancelOrder(state, { ...o, createdAt: o.createdAt.getTime() }, now);
    await tx.update(marketOrders).set({ status: "cancelled", closedAt: new Date(now) }).where(eq(marketOrders.id, o.id));
  }
  // Save what it carries before its buildings go, so their production and tax count up to now.
  await saveHouse(tx, loaded.row, state);

  const mustering = await tx
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(and(eq(campaigns.cityId, city.id), eq(campaigns.status, "mustering")));
  if (mustering.length > 0) {
    await tx.delete(campaignContributions).where(
      and(
        eq(campaignContributions.houseId, houseId),
        inArray(
          campaignContributions.campaignId,
          mustering.map((c) => c.id),
        ),
      ),
    );
  }
  const open = await tx
    .select({ id: proposals.id, proposer: proposals.proposerHouseId })
    .from(proposals)
    .where(and(eq(proposals.cityId, city.id), eq(proposals.status, "open")));
  if (open.length > 0) {
    await tx.delete(votes).where(
      and(
        eq(votes.houseId, houseId),
        inArray(
          votes.proposalId,
          open.map((p) => p.id),
        ),
      ),
    );
  }
  for (const p of open.filter((x) => x.proposer === houseId)) await failProposal(tx, p.id, "house_not_in_city");

  await tx.delete(buildings).where(eq(buildings.houseId, houseId));
  await tx.update(plots).set({ ownerHouseId: null }).where(eq(plots.ownerHouseId, houseId));
  return { state, touched: [...touched] };
}

export function exileEventHandlers(onScheduled: (dueAt: number) => void = () => {}): EventHandlers {
  return {
    [EXILE_HOUSE]: async (tx, event) => {
      const { houseId, fromCityId, proposalId } = event.payload as unknown as ExilePayload;
      const now = event.dueAt.getTime();
      const [first] = await tx.select().from(houses).where(eq(houses.id, houseId));
      if (!first || first.cityId !== fromCityId) return;
      await lockWorld(tx, first.worldId);
      const existingCamp = await openCamp(tx, fromCityId);
      const locked = await lockCities(tx, [fromCityId, ...(existingCamp ? [existingCamp.id] : [])]);
      const city = locked.get(fromCityId);
      const [house] = await tx.select().from(houses).where(eq(houses.id, houseId));
      if (!city || !house || house.cityId !== fromCityId) return;

      // The vote closed a moment ago; check again what may have changed since.
      const { influence } = await loadInfluence(tx, city.id, now);
      const refused: CouncilError | null =
        house.retinueAway > 0 ? "house_away" : activeLord(city, influence) === houseId ? "target_is_lord" : null;
      const site = existingCamp
        ? existingCamp.site
        : nearestFreeSite(
            city.site,
            new Set((await tx.select({ site: cities.site }).from(cities).where(eq(cities.worldId, city.worldId))).map((c) => c.site)),
          );
      if (refused || site === null) {
        await failProposal(tx, proposalId, refused ?? "no_free_site");
        return { cityId: city.id, city: ["council"] };
      }

      const { state, touched } = await leaveCity(tx, city, houseId, now);
      const campId =
        existingCamp?.id ??
        (await createCity(tx, city.worldId, await campName(tx, city.worldId, house.name), {
          site,
          foundedAt: now,
          campOf: city.id,
        }));
      if (!existingCamp) await lockCity(tx, campId);
      await moveHouse(tx, houseId, campId, now, {
        resources: exileStores(state.resources),
        retinue: state.retinue,
        produced: state.produced,
      });
      await tx
        .insert(grudges)
        .values({ worldId: city.worldId, houseId, cityId: city.id, since: new Date(now) })
        .onConflictDoUpdate({ target: [grudges.houseId, grudges.cityId], set: { since: new Date(now), avengedAt: null } });
      onScheduled(now);

      const others = await tx.select({ id: cities.id }).from(cities).where(eq(cities.worldId, city.worldId));
      return [
        {
          cityId: city.id,
          city: ["city", "council", "influence", "loans", "market", "treasury", "war", "region"],
          houses: [houseId, ...touched],
        },
        { cityId: campId, city: ["city", "council", "influence", "region", "war"] },
        ...others
          .filter((c) => c.id !== city.id && c.id !== campId)
          .map((c) => ({ cityId: c.id, city: ["region"] }) satisfies Change),
      ] satisfies Change[];
    },
  };
}

// ---- The grudge in battle

/** Houses among `houseIds` bearing an unavenged grudge against `cityId`. */
export async function bearingGrudge(db: DbOrTx, cityId: string, houseIds: readonly string[]): Promise<Set<string>> {
  if (houseIds.length === 0) return new Set();
  const rows = await db
    .select({ houseId: grudges.houseId })
    .from(grudges)
    .where(and(eq(grudges.cityId, cityId), isNull(grudges.avengedAt), inArray(grudges.houseId, [...houseIds])));
  return new Set(rows.map((r) => r.houseId));
}

/** Morale of a side in a battle against `enemyCityId` (see grudgeMorale). */
export async function sideMorale(db: DbOrTx, enemyCityId: string, side: readonly { houseId: string; men: number }[]): Promise<number> {
  const bearing = await bearingGrudge(
    db,
    enemyCityId,
    side.map((s) => s.houseId),
  );
  return grudgeMorale(side.map((s) => ({ men: s.men, grudge: bearing.has(s.houseId) })));
}

/** The houses that marched against the city that drove them out are avenged once it falls or gives in. */
export async function avenge(tx: Tx, cityId: string, houseIds: readonly string[], now: number): Promise<void> {
  if (houseIds.length === 0) return;
  await tx
    .update(grudges)
    .set({ avengedAt: new Date(now) })
    .where(and(eq(grudges.cityId, cityId), isNull(grudges.avengedAt), inArray(grudges.houseId, [...houseIds])));
}

/** The grudges a house bears, for its war view. */
export async function grudgesOf(db: DbOrTx, houseId: string): Promise<GrudgeView[]> {
  const rows = await db
    .select({ cityId: grudges.cityId, name: cities.name, since: grudges.since })
    .from(grudges)
    .innerJoin(cities, eq(cities.id, grudges.cityId))
    .where(and(eq(grudges.houseId, houseId), isNull(grudges.avengedAt)))
    .orderBy(asc(grudges.since));
  return rows.map((r) => ({ city: { id: r.cityId, name: r.name }, since: r.since.getTime() }));
}

/** Whether a city is a camp that cannot wage war. */
export function campAtPeace(city: CityRow): boolean {
  return isCamp(city.wallsLevel);
}
