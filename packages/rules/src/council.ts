import {
  BALANCE,
  RESOURCE_IDS,
  type ResourceAmounts,
  type ResourceId,
  type SharedBuildingType,
} from "./balance.ts";
import type { RuleResult } from "./house.ts";
import type { GateSide } from "./layout.ts";

export type FortificationTarget = "walls" | GateSide;

/** Everything the council can vote on. */
export type ProposalAction =
  | { type: "build_shared"; buildingType: SharedBuildingType; plotId: string }
  | { type: "upgrade_shared"; buildingId: string }
  | { type: "upgrade_fortification"; target: FortificationTarget }
  | { type: "set_tax"; rate: number }
  | { type: "grant_plot"; plotId: string; houseId: string }
  | { type: "grant_resources"; houseId: string; resources: ResourceAmounts }
  /** Attack another city through one of its gates. Against the city's own overlord it is a revolt. */
  | { type: "campaign"; targetCityId: string; gate: GateSide }
  /** Give in to the army besieging the city: it becomes a vassal without a battle. */
  | { type: "accept_peace"; campaignId: string }
  /** Offer an alliance to another city, or accept its offer. Allies cannot attack each other. */
  | { type: "alliance"; cityId: string }
  | { type: "end_alliance"; cityId: string }
  /** The opposition's vote to depose the lord of the city (M7); only houses other than the lord vote. */
  | { type: "depose_lord" }
  /** Drive a house out of the city (M8); it needs a majority by influence and by houses (see exileTally). */
  | { type: "exile"; houseId: string };

export type ProposalType = ProposalAction["type"];
export type VoteChoice = "yes" | "no";

export type CouncilError =
  | "too_many_proposals"
  | "invalid_tax_rate"
  | "plot_not_free"
  | "house_not_in_city"
  | "treasury_short"
  | "no_shared_slot"
  | "shared_building_busy"
  | "max_level"
  | "proposal_closed"
  | "nothing_to_grant"
  | "same_city"
  | "target_is_vassal"
  | "campaign_active"
  | "target_busy"
  | "no_siege"
  | "target_is_ally"
  | "target_protected"
  | "already_allied"
  | "alliance_offered"
  | "not_allied"
  | "no_lord"
  | "lord_cannot_depose"
  // M8: exile and camps
  | "cannot_exile_self"
  | "target_is_lord"
  | "house_away"
  | "no_free_site"
  | "too_few_houses"
  | "target_too_small"
  | "no_walls";

export interface Tally {
  yes: number;
  no: number;
  cast: number;
  /** Votes needed for the result to count. */
  quorum: number;
  quorumMet: boolean;
  /** Majority of the votes cast said yes and the quorum was met. */
  passed: boolean;
}

export function quorumFor(houseCount: number): number {
  return Math.max(1, Math.ceil(houseCount * BALANCE.council.quorumShare));
}

export function tally(votes: readonly { choice: VoteChoice }[], houseCount: number): Tally {
  const yes = votes.filter((v) => v.choice === "yes").length;
  const no = votes.length - yes;
  const quorum = quorumFor(houseCount);
  const quorumMet = votes.length >= quorum;
  return { yes, no, cast: votes.length, quorum, quorumMet, passed: quorumMet && yes > no };
}

/** A vote may end before its time once every house has voted; the result can no longer change. */
export function everyoneVoted(votesCast: number, houseCount: number): boolean {
  return houseCount > 0 && votesCast >= houseCount;
}

export function voteDuration(underSiege: boolean): number {
  return underSiege ? BALANCE.council.siegeVoteDurationMs : BALANCE.council.voteDurationMs;
}

export function validateTaxRate(rate: number): CouncilError | null {
  const { minTaxRate, maxTaxRate } = BALANCE.council;
  // Whole percents only, so the rate reads cleanly in the UI.
  const whole = Math.abs(rate * 100 - Math.round(rate * 100)) < 1e-9;
  return Number.isFinite(rate) && whole && rate >= minTaxRate && rate <= maxTaxRate ? null : "invalid_tax_rate";
}

function scaled(cost: ResourceAmounts, level: number): Record<ResourceId, number> {
  const factor = BALANCE.levels.costGrowth ** (level - 1);
  const result = {} as Record<ResourceId, number>;
  for (const r of RESOURCE_IDS) result[r] = Math.ceil((cost[r] ?? 0) * factor);
  return result;
}

function scaledTime(ms: number, level: number): number {
  return Math.round(ms * BALANCE.levels.timeGrowth ** (level - 1));
}

export function sharedBuildingCost(type: SharedBuildingType, level: number): Record<ResourceId, number> {
  return scaled(BALANCE.sharedBuildings[type].cost, level);
}

export function sharedBuildingTime(type: SharedBuildingType, level: number): number {
  return scaledTime(BALANCE.sharedBuildings[type].buildTimeMs, level);
}

/** What raising walls or a gate to `level` is: the palisade with its gates at level 1, stone from level 2. */
function fortificationDefinition(target: FortificationTarget, level: number) {
  const F = BALANCE.fortifications;
  if (level <= 1) return { definition: F.palisade, step: 1 };
  return { definition: target === "walls" ? F.walls : F.gate, step: level - 1 };
}

/** Cost of raising walls or a gate to `level` (M8: level 1 is the wooden palisade, level 2 the first stone). */
export function fortificationCost(target: FortificationTarget, level: number): Record<ResourceId, number> {
  const { definition, step } = fortificationDefinition(target, level);
  return scaled(definition.cost, step);
}

export function fortificationTime(target: FortificationTarget, level: number): number {
  const { definition, step } = fortificationDefinition(target, level);
  return scaledTime(definition.buildTimeMs, step);
}

/**
 * Whether the council may raise `target` to the next level: gates are built with the palisade and raised on their
 * own only once there is one.
 */
export function validateFortification(target: FortificationTarget, walls: number, current: number): CouncilError | null {
  if (current >= BALANCE.fortifications.maxLevel) return "max_level";
  return target !== "walls" && walls < 1 ? "no_walls" : null;
}

/** The gates after the walls reach `walls`: a palisade brings its wooden gates. */
export function gatesWithWalls<T extends Record<string, number>>(gates: T, walls: number): T {
  if (walls < 1) return gates;
  return Object.fromEntries(Object.entries(gates).map(([g, l]) => [g, Math.max(l, 1)])) as T;
}

/** Takes a cost out of the treasury, or says it is short. */
export function payFromTreasury(
  treasury: Record<ResourceId, number>,
  cost: ResourceAmounts,
): RuleResult<Record<ResourceId, number>> | { ok: false; error: CouncilError } {
  const after = { ...treasury };
  for (const r of RESOURCE_IDS) {
    const amount = cost[r] ?? 0;
    if (after[r] + 1e-6 < amount) return { ok: false, error: "treasury_short" };
    after[r] = Math.max(0, after[r] - amount);
  }
  return { ok: true, value: after };
}
