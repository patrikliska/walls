/** The lord of a city (M7): who rules, checked against the city's influence whenever it matters. */
import { BALANCE, influenceShare, lordRules, type CityInfluence } from "@hradby/rules";
import { eq } from "drizzle-orm";
import type { DbOrTx } from "../db/client.ts";
import { cities, houses } from "../db/schema.ts";
import type { CityRow } from "./repository.ts";

/** The house that rules the city now: its stored lord, while that lord still holds more than half. */
export function activeLord(city: CityRow, influence: CityInfluence): string | null {
  const lord = city.lordHouseId;
  return lord && lordRules(influenceShare(influence, lord)) ? lord : null;
}

/**
 * Clears a lord who no longer rules (their influence fell to half or below). The caller holds the city lock.
 * Returns the lord who still rules, if any.
 */
export async function settleLord(db: DbOrTx, city: CityRow, influence: CityInfluence): Promise<string | null> {
  const lord = activeLord(city, influence);
  if (city.lordHouseId && !lord) {
    await db.update(cities).set({ lordHouseId: null, lordSince: null }).where(eq(cities.id, city.id));
  }
  return lord;
}

/** Deposes the lord: the city has none, and the deposed house waits before it may declare itself again. */
export async function deposeLord(db: DbOrTx, city: CityRow, now: number): Promise<void> {
  if (!city.lordHouseId) return;
  await db
    .update(houses)
    .set({ lordCooldownUntil: new Date(now + BALANCE.lord.cooldownMs) })
    .where(eq(houses.id, city.lordHouseId));
  await db.update(cities).set({ lordHouseId: null, lordSince: null }).where(eq(cities.id, city.id));
}
