/**
 * Influence in a city (M7): what a house owns there, and the shares it holds in NPC houses. Influence weights a
 * house's vote in the council and decides whether a house may rule the city as its lord. Everything here is
 * computed from the current state; nothing is stored, so it can never drift.
 */
import { BALANCE, RESOURCE_IDS, type BuildingType, type PlotKind, type ResourceId } from "./balance.ts";
import { levelCost } from "./construction.ts";
import type { CityLayout, DistrictIndex, PlotSpec } from "./layout.ts";

const { influence: I, shares: S, lord: L } = BALANCE;

/** Influence points of a set of resources, at the valuation in the balance. */
export function valueOf(amounts: Partial<Record<ResourceId, number>>): number {
  return RESOURCE_IDS.reduce((total, r) => total + (amounts[r] ?? 0) * I.values[r], 0);
}

/** What a building of `type` at `level` cost to raise from nothing, in influence points. */
export function buildingValue(type: BuildingType, level: number): number {
  let total = 0;
  for (let l = 1; l <= level; l++) total += valueOf(levelCost(type, l));
  return total;
}

export interface Estate {
  plots: readonly PlotKind[];
  buildings: readonly { type: BuildingType; level: number }[];
}

/** Influence points of everything a house (or an NPC house) owns in the city. */
export function propertyValue(estate: Estate): number {
  const plots = estate.plots.reduce((total, kind) => total + I.plotValue[kind], 0);
  return plots + estate.buildings.reduce((total, b) => total + buildingValue(b.type, b.level), 0);
}

export interface InfluenceInput {
  /** Houses of players: their property value and the shares they hold, by NPC house. */
  houses: readonly { id: string; property: number; shares: ReadonlyMap<string, number> }[];
  /** NPC houses still standing: their property value. */
  npcs: readonly { id: string; property: number }[];
}

export interface CityInfluence {
  /** Influence of each player's house: its property plus its part of the NPC houses it holds shares in. */
  houses: Map<string, number>;
  /** What each NPC house still weighs on its own: the part of it no player holds. */
  npcs: Map<string, number>;
  /** The whole city: every house's influence and every NPC house's own part. */
  total: number;
  /** Influence of the houses that vote (players only). */
  voting: number;
}

export function cityInfluence(input: InfluenceInput): CityInfluence {
  const npcValue = new Map(input.npcs.map((n) => [n.id, n.property]));
  const held = new Map<string, number>();
  const houses = new Map<string, number>();
  for (const h of input.houses) {
    let total = h.property;
    for (const [npcId, count] of h.shares) {
      total += ((npcValue.get(npcId) ?? 0) * count) / S.perHouse;
      held.set(npcId, (held.get(npcId) ?? 0) + count);
    }
    houses.set(h.id, total);
  }
  const npcs = new Map(
    input.npcs.map((n) => [n.id, (n.property * Math.max(0, S.perHouse - (held.get(n.id) ?? 0))) / S.perHouse]),
  );
  const voting = [...houses.values()].reduce((a, b) => a + b, 0);
  const total = voting + [...npcs.values()].reduce((a, b) => a + b, 0);
  return { houses, npcs, total, voting };
}

/** A house's share of the whole city's influence, 0..1. */
export function influenceShare(influence: CityInfluence, houseId: string): number {
  return influence.total > 0 ? (influence.houses.get(houseId) ?? 0) / influence.total : 0;
}

// ---- The council, weighted by influence

export interface WeightedTally {
  yes: number;
  no: number;
  cast: number;
  /** Influence that must vote for the result to count. */
  quorum: number;
  quorumMet: boolean;
  passed: boolean;
}

/** Votes weighted by each voter's influence; a majority of the influence cast decides, given the quorum. */
export function weightedTally(
  votes: readonly { houseId: string; choice: "yes" | "no" }[],
  influence: CityInfluence,
): WeightedTally {
  let yes = 0;
  let no = 0;
  for (const v of votes) {
    const weight = influence.houses.get(v.houseId) ?? 0;
    if (v.choice === "yes") yes += weight;
    else no += weight;
  }
  const cast = yes + no;
  const quorum = influence.voting * I.quorumShare;
  const quorumMet = cast > 0 && cast + 1e-9 >= quorum;
  return { yes, no, cast, quorum, quorumMet, passed: quorumMet && yes > no };
}

/** How long a vote lasts: shorter during a siege, and with every level of the town hall. */
export function voteDurationAt(underSiege: boolean, townHallLevel: number): number {
  const base = underSiege ? BALANCE.council.siegeVoteDurationMs : BALANCE.council.voteDurationMs;
  const { voteSpeedupPerLevel, minVoteShare } = BALANCE.townHall;
  return Math.round(base * Math.max(minVoteShare, 1 - voteSpeedupPerLevel * townHallLevel));
}

// ---- The lord of the city

export type LordError = "no_town_hall" | "not_enough_influence" | "lord_cooldown" | "already_lord";

/** Whether a house may declare itself lord now. */
export function canDeclareLord(
  share: number,
  townHallLevel: number,
  cooldownUntil: number | null,
  now: number,
): LordError | null {
  if (townHallLevel < 1) return "no_town_hall";
  if (cooldownUntil !== null && now < cooldownUntil) return "lord_cooldown";
  return share > L.threshold ? null : "not_enough_influence";
}

/** A lord rules only while its influence stays above the threshold; below it, the council is back. */
export function lordRules(share: number): boolean {
  return share > L.threshold;
}

/** Share of the whole city's influence the opposition needs to depose a lord who has ruled for `ruledMs`. */
export function conspiracyThreshold(ruledMs: number): number {
  const { start, perDay, min } = L.conspiracy;
  return Math.max(min, start - perDay * Math.floor(Math.max(0, ruledMs) / BALANCE.time.DAY_MS));
}

/**
 * The opposition's vote to depose the lord: only houses other than the lord vote, and it passes when the yes
 * side outweighs the no side and reaches the threshold of the whole city's influence (see conspiracyThreshold).
 */
export function conspiracyPasses(tally: { yes: number; no: number }, influence: CityInfluence, ruledMs: number): boolean {
  return tally.yes > tally.no && tally.yes + 1e-9 >= influence.total * conspiracyThreshold(ruledMs);
}

// ---- Shares of NPC houses

/** The base price of one share: a hundredth of the NPC house's value, in silver. */
export function shareBase(npcValue: number): number {
  return (npcValue / S.perHouse) * S.silverPerPoint;
}

/** Price of the share sold when players already hold `held` shares of the house (before fees). */
export function sharePrice(npcValue: number, held: number): number {
  return shareBase(npcValue) * (1 + (S.priceGrowth * held) / S.perHouse);
}

/** The market fee on share trades at a market level; null without a market, where shares cannot be traded. */
export function marketFee(marketLevel: number): number | null {
  if (marketLevel < 1) return null;
  return S.marketFee[Math.min(marketLevel, S.marketFee.length) - 1] ?? null;
}

export interface ShareTrade {
  /** Silver the buyer pays, or the seller receives, in whole units. */
  silver: number;
  /** The part of it that goes to the city's treasury as the market fee. */
  fee: number;
}

/** Buying `count` shares from the NPC house while players hold `held` of them. */
export function buyShares(npcValue: number, held: number, count: number, fee: number, lord: boolean): ShareTrade {
  let price = 0;
  for (let k = 0; k < count; k++) price += sharePrice(npcValue, held + k);
  if (lord) price *= 1 + L.sharePremium;
  return { silver: Math.ceil(price * (1 + fee)), fee: Math.ceil(price * fee) };
}

/** Selling `count` shares back to the NPC house while players hold `held` of them. */
export function sellShares(npcValue: number, held: number, count: number, fee: number): ShareTrade {
  let price = 0;
  for (let k = 1; k <= count; k++) price += sharePrice(npcValue, held - k);
  return { silver: Math.floor(price * (1 - fee)), fee: Math.ceil(price * fee) };
}

/** Silver per game hour a holder of `count` shares receives from an NPC house worth `npcValue`. */
export function dividendRate(npcValue: number, count: number): number {
  return (npcValue * S.dividendPerPointHour * count) / S.perHouse;
}

/**
 * Taking an NPC house over: when a house's shares reach `BALANCE.shares.takeover`, it buys the other holders out
 * at the base price and the NPC house's plots and buildings become its own. Returns what each other holder gets.
 */
export function buyOut(npcValue: number, holders: ReadonlyMap<string, number>, taker: string): Map<string, number> {
  const payouts = new Map<string, number>();
  for (const [houseId, count] of holders) {
    if (houseId !== taker && count > 0) payouts.set(houseId, Math.ceil(shareBase(npcValue) * count));
  }
  return payouts;
}

// ---- NPC houses of a new city

export interface NpcEstate {
  name: string;
  district: DistrictIndex;
  /** Plots it owns, with the building on each. */
  plots: { plot: PlotSpec; type: BuildingType; level: number }[];
}

/**
 * The NPC houses a city starts with: one per district, owning the city plots of its district nearest the square
 * (the most valuable, so there is something to win) with the buildings of `BALANCE.npc.estate`. Plots in `taken`
 * ("x,y", for a city that already has houses) are left out.
 */
export function npcEstates(layout: CityLayout, taken: ReadonlySet<string> = new Set()): NpcEstate[] {
  const center = layout.size / 2;
  const distance = (p: PlotSpec) => Math.max(Math.abs(p.x + 0.5 - center), Math.abs(p.y + 0.5 - center));
  return Array.from({ length: BALANCE.npc.housesPerCity }, (_, i) => {
    const district = (i % BALANCE.city.districts) as DistrictIndex;
    const plots = layout.plots
      .filter((p) => p.district === district && p.kind === "city" && !taken.has(`${p.x},${p.y}`))
      .toSorted((a, b) => distance(a) - distance(b) || a.y - b.y || a.x - b.x)
      .slice(0, BALANCE.npc.estate.length);
    return {
      name: BALANCE.npc.names[i % BALANCE.npc.names.length] ?? `Rod ${i + 1}`,
      district,
      plots: plots.map((plot, k) => {
        const building = BALANCE.npc.estate[k % BALANCE.npc.estate.length] ?? { type: "home" as const, level: 1 };
        return { plot, type: building.type, level: building.level };
      }),
    };
  });
}

/** The level an NPC building of `baseLevel` has grown to, `ageMs` after its city was founded. */
export function npcLevel(baseLevel: number, ageMs: number): number {
  return Math.min(BALANCE.levels.max, baseLevel + Math.max(0, Math.floor(ageMs / BALANCE.npc.growthMs)));
}

/** The property value of an NPC house's estate, `ageMs` after its city was founded. */
export function npcEstateValue(estate: NpcEstate, ageMs = 0): number {
  return propertyValue({
    plots: estate.plots.map((p) => p.plot.kind),
    buildings: estate.plots.map((p) => ({ type: p.type, level: npcLevel(p.level, ageMs) })),
  });
}
