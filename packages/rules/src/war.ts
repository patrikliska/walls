import { BALANCE, RESOURCE_IDS, type ResourceAmounts, type ResourceId } from "./balance.ts";
import { settle } from "./economy.ts";
import { availableWorkers, debit, has, type HouseState, type RuleResult } from "./house.ts";

// ---- Retinue

/** What recruiting `men` costs. */
export function recruitCost(men: number): Record<ResourceId, number> {
  const cost = {} as Record<ResourceId, number>;
  const base: ResourceAmounts = BALANCE.war.recruitCost;
  for (const r of RESOURCE_IDS) cost[r] = (base[r] ?? 0) * men;
  return cost;
}

/** Turns free residents into men of the retinue, paying for their weapons. */
export function recruit(house: HouseState, men: number, now: number): RuleResult<HouseState> {
  if (!Number.isInteger(men) || men < 1 || men > BALANCE.war.maxRecruitAtOnce) return { ok: false, error: "invalid_quantity" };
  const settled = settle(house, now);
  if (availableWorkers(settled) < men) return { ok: false, error: "not_enough_residents" };
  const cost = recruitCost(men);
  if (!has(settled, cost)) return { ok: false, error: "not_enough_resources" };
  return { ok: true, value: { ...debit(settled, cost), retinue: settled.retinue + men } };
}

/** Sends men of the retinue back to work. Their weapons are not returned. */
export function dismiss(house: HouseState, men: number, now: number): RuleResult<HouseState> {
  if (!Number.isInteger(men) || men < 1) return { ok: false, error: "invalid_quantity" };
  if (men > house.retinue) return { ok: false, error: "not_enough_men" };
  const settled = settle(house, now);
  return { ok: true, value: { ...settled, retinue: settled.retinue - men } };
}

// ---- Positions on the regional map

export interface MapPoint {
  x: number;
  y: number;
}

/** Where site `index` of the regional map lies: sites fill a square spiral around the first one, `citySpacing` leagues apart. */
export function cityMapPosition(index: number): MapPoint {
  let x = 0;
  let y = 0;
  // Walk the spiral: 1 right, 1 down, 2 left, 2 up, 3 right, ...
  const steps: [number, number][] = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  let walked = 0;
  for (let leg = 0; walked < index; leg++) {
    const [dx, dy] = steps[leg % 4] ?? [0, 0];
    const length = Math.floor(leg / 2) + 1;
    for (let i = 0; i < length && walked < index; i++, walked++) {
      x += dx;
      y += dy;
    }
  }
  return { x: x * BALANCE.world.citySpacing, y: y * BALANCE.world.citySpacing };
}

export function mapDistance(a: MapPoint, b: MapPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** How long an army marches between two cities `distance` leagues apart. */
export function marchDuration(distance: number): number {
  return Math.round((distance / BALANCE.war.marchLeaguesPerHour) * BALANCE.time.HOUR_MS);
}

// ---- Loot and tribute

/** What a city's granaries keep safe: the same amount of every resource. */
export function granaryProtection(granaryLevels: number): number {
  return granaryLevels * BALANCE.war.granaryProtectionPerLevel;
}

/** Whole units taken from a treasury: `share` of everything above what the granaries protect. */
export function seize(
  treasury: Record<ResourceId, number>,
  share: number,
  granaryLevels: number,
): { taken: Record<ResourceId, number>; left: Record<ResourceId, number> } {
  const protectedAmount = granaryProtection(granaryLevels);
  const taken = {} as Record<ResourceId, number>;
  const left = {} as Record<ResourceId, number>;
  for (const r of RESOURCE_IDS) {
    taken[r] = Math.floor(Math.max(0, treasury[r] - protectedAmount) * share);
    left[r] = Math.max(0, treasury[r] - taken[r]);
  }
  return { taken, left };
}

/** The treasury after a day's upkeep: `BALANCE.treasury.upkeepShare` of what the granaries do not keep safe. */
export function afterUpkeep(treasury: Record<ResourceId, number>, granaryLevels: number): Record<ResourceId, number> {
  return seize(treasury, BALANCE.treasury.upkeepShare, granaryLevels).left;
}

/**
 * Splits `total` whole units in proportion to `weights` (largest remainder; ties go to the earlier entry).
 * The parts always sum to `total` when any weight is positive.
 */
export function splitProportionally(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + Math.max(0, b), 0);
  if (sum <= 0 || total <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (Math.max(0, w) * total) / sum);
  const parts = exact.map(Math.floor);
  let rest = total - parts.reduce((a, b) => a + b, 0);
  const order = exact.map((e, i) => ({ i, frac: e - Math.floor(e) })).toSorted((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (rest <= 0) break;
    if ((weights[i] ?? 0) <= 0) continue;
    parts[i] = (parts[i] ?? 0) + 1;
    rest -= 1;
  }
  return parts;
}

/** Loot split among the houses that marched, by the men each sent. */
export function splitLoot(
  loot: Record<ResourceId, number>,
  contributions: readonly { houseId: string; men: number }[],
): Map<string, Record<ResourceId, number>> {
  const shares = new Map<string, Record<ResourceId, number>>();
  for (const c of contributions) {
    const empty = {} as Record<ResourceId, number>;
    for (const r of RESOURCE_IDS) empty[r] = 0;
    shares.set(c.houseId, empty);
  }
  const weights = contributions.map((c) => c.men);
  for (const r of RESOURCE_IDS) {
    splitProportionally(Math.floor(loot[r]), weights).forEach((amount, i) => {
      const share = shares.get(contributions[i]?.houseId ?? "");
      if (share) share[r] += amount;
    });
  }
  return shares;
}

/** When the next tribute after `at` is due for a vassalage that began at `since`. */
export function nextTributeAt(since: number, at: number): number {
  const interval = BALANCE.war.tributeIntervalMs;
  return since + Math.max(1, Math.floor((at - since) / interval) + 1) * interval;
}

// ---- Seeded randomness (architecture rule 4: the seed comes in as a parameter)

/** A small, fast deterministic generator (mulberry32) returning numbers in [0, 1). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
