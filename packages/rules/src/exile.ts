/**
 * Exile, camps and the grudge (M8). Pure rules: who may be exiled and how the vote counts, where the exiles go,
 * and how much stronger a grudge makes them.
 */
import { BALANCE, RESOURCE_IDS, type ResourceId } from "./balance.ts";
import type { CityInfluence, WeightedTally } from "./influence.ts";
import { weightedTally } from "./influence.ts";
import { mapDistance } from "./war.ts";
import { sitePosition } from "./world.ts";

export type ExileError = "cannot_exile_self" | "target_is_lord" | "house_not_in_city" | "house_away" | "no_free_site";

/** Who may be put to the vote: another house of the city, not its ruling lord. */
export function validateExile(target: { inCity: boolean; isLord: boolean }, proposerIsTarget: boolean): ExileError | null {
  if (!target.inCity) return "house_not_in_city";
  if (proposerIsTarget) return "cannot_exile_self";
  return target.isLord ? "target_is_lord" : null;
}

export interface ExileTally extends WeightedTally {
  /** Houses that voted yes and no, counted by head. */
  yesHouses: number;
  noHouses: number;
}

/**
 * An exile passes with a majority of the influence cast (given the quorum) and a majority of the houses that
 * voted, so no single dominant house, a lord included, can drive the others out alone.
 */
export function exileTally(votes: readonly { houseId: string; choice: "yes" | "no" }[], influence: CityInfluence): ExileTally {
  const weighted = weightedTally(votes, influence);
  const yesHouses = votes.filter((v) => v.choice === "yes").length;
  const noHouses = votes.length - yesHouses;
  return { ...weighted, yesHouses, noHouses, passed: weighted.passed && yesHouses > noHouses };
}

/** Whether a city is still a camp: one that has not raised its walls yet. */
export function isCamp(wallsLevel: number): boolean {
  return wallsLevel <= BALANCE.camp.wallsLevel;
}

/** The free site of the regional map nearest to `fromSite` (the lower site on a tie), or null when none is left. */
export function nearestFreeSite(fromSite: number, taken: ReadonlySet<number>): number | null {
  const from = sitePosition(fromSite);
  let best: { site: number; distance: number } | null = null;
  for (let site = 0; site < BALANCE.world.sites; site++) {
    if (taken.has(site)) continue;
    const distance = mapDistance(from, sitePosition(site));
    if (!best || distance < best.distance - 1e-9) best = { site, distance };
  }
  return best?.site ?? null;
}

/**
 * Extra strength of one side in a battle against a city some of its men bear a grudge against: the grudge bonus
 * for the share of the side's men whose houses were driven out of that city.
 */
export function grudgeMorale(groups: readonly { men: number; grudge: boolean }[]): number {
  const total = groups.reduce((sum, g) => sum + Math.max(0, g.men), 0);
  if (total <= 0) return 0;
  const bearing = groups.reduce((sum, g) => sum + (g.grudge ? Math.max(0, g.men) : 0), 0);
  return (BALANCE.exile.grudgeBonus * bearing) / total;
}

/** What an exile brings to its camp: its stores, but never less of anything than a new house starts with. */
export function exileStores(resources: Readonly<Record<ResourceId, number>>): Record<ResourceId, number> {
  const start: Partial<Record<ResourceId, number>> = BALANCE.house.startingResources;
  const result = {} as Record<ResourceId, number>;
  for (const r of RESOURCE_IDS) result[r] = Math.max(resources[r], start[r] ?? 0);
  return result;
}

/** Whether a camp of `houses` houses may raise its walls and so grow into a city. */
export function canGrow(houses: number): boolean {
  return houses >= BALANCE.camp.housesToGrow;
}

/** A camp neither leads campaigns nor can be attacked: war begins once it has grown into a city. */
export function canWage(wallsLevel: number): boolean {
  return !isCamp(wallsLevel);
}
