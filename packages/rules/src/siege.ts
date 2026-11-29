import { BALANCE, type PlotKind } from "./balance.ts";
import type { CityLayout, GateSide } from "./layout.ts";
import { seededRandom, splitProportionally } from "./war.ts";

export const DEFENSE_POSTS = ["wall", "gate", "fire"] as const;
/** Where a house's retinue stands during a siege: on the wall, at the gate or fighting fires. */
export type DefensePost = (typeof DEFENSE_POSTS)[number];

export type SiegePhase = "sortie" | "ravage" | "gate" | "city";
export type SiegeWinner = "attackers" | "defenders";

/** A building the attackers can reach. */
export interface SiegeTarget {
  buildingId: string;
  plotId: string;
  level: number;
}

export interface SiegeInput {
  seed: number;
  /** Contingents of the attacking houses. */
  attackers: readonly { houseId: string; men: number }[];
  /** The defending houses' retinues at home, where they stand and whether they join the sortie. */
  defenders: readonly { houseId: string; men: number; post: DefensePost; sortie: boolean }[];
  /** Sum of the barracks levels of each city. */
  attackerBarracks: number;
  defenderBarracks: number;
  /**
   * Extra strength of each side from a grudge (M8, see grudgeMorale): 0.1 makes its men fight 10 % stronger.
   * Missing means none.
   */
  attackerMorale?: number;
  defenderMorale?: number;
  wallsLevel: number;
  /** Level of the attacked gate. */
  gateLevel: number;
  /** Rural buildings at the attacked gate, closest first. */
  rural: readonly SiegeTarget[];
  /** City buildings, closest to the attacked gate first. */
  city: readonly SiegeTarget[];
}

export type DefenderCounts = Record<DefensePost | "sortie", number>;

/** One round of the log; counts are what is left after the round. */
export interface SiegeRound {
  /** 1-based, across the whole siege. */
  round: number;
  phase: SiegePhase;
  attackers: number;
  defenders: DefenderCounts;
  attackersLost: number;
  defendersLost: number;
  gateHp: number;
  /** Plots whose building was hit this round and lost a level. */
  burned: string[];
  /** Plots whose fire the defenders put out this round. */
  saved: string[];
}

/** What the client replays (architecture rule 6). */
export interface SiegeLog {
  gateMaxHp: number;
  start: { attackers: number; defenders: DefenderCounts };
  rounds: SiegeRound[];
  winner: SiegeWinner;
  /** Whether the attackers got through the gate. */
  breached: boolean;
}

export interface SiegeResult {
  log: SiegeLog;
  winner: SiegeWinner;
  /** Men lost per house. */
  attackerLosses: Record<string, number>;
  defenderLosses: Record<string, number>;
  /** Buildings that lost a level, with the level they end at; 0 means razed. */
  damage: { buildingId: string; plotId: string; level: number }[];
}

interface Group {
  houseId: string;
  men: number;
  post: DefensePost;
  sortie: boolean;
}

const sum = (groups: readonly { men: number }[]) => groups.reduce((total, g) => total + g.men, 0);

/** Takes `count` men from the groups in proportion to their size. */
function takeLosses(groups: readonly { men: number }[], count: number, ledger: Record<string, number>, ids: readonly string[]) {
  const parts = splitProportionally(
    Math.min(count, sum(groups)),
    groups.map((g) => g.men),
  );
  parts.forEach((lost, i) => {
    const group = groups[i];
    if (!group || lost === 0) return;
    group.men -= lost;
    const id = ids[i] ?? "";
    ledger[id] = (ledger[id] ?? 0) + lost;
  });
}

/**
 * Plays out a siege (architecture rule 6): pure and deterministic, the same input and seed always give the same log.
 * Order of events: the sortie, the ravaging of rural plots at the gate, the assault on the gate, the fight inside.
 * Inside, the defenders give up once few of them are left: a defeated city is not destroyed.
 */
export function simulateSiege(input: SiegeInput): SiegeResult {
  const w = BALANCE.war;
  const random = seededRandom(input.seed);
  /** Rounds a non-negative amount to a whole number at random, keeping its expected value. */
  const whole = (value: number) => {
    const floor = Math.floor(value);
    return floor + (random() < value - floor ? 1 : 0);
  };
  const hits = (strength: number) => whole(strength * w.lethality * (1 + w.variance * (2 * random() - 1)));

  const attackers = input.attackers.filter((a) => a.men > 0).map((a) => ({ ...a }));
  const defenders: Group[] = input.defenders.filter((d) => d.men > 0).map((d) => ({ ...d }));
  const attackerLosses: Record<string, number> = {};
  const defenderLosses: Record<string, number> = {};
  const attackMult = (1 + w.barracksBonusPerLevel * input.attackerBarracks) * (1 + (input.attackerMorale ?? 0));
  const defenseMult = (1 + w.barracksBonusPerLevel * input.defenderBarracks) * (1 + (input.defenderMorale ?? 0));
  const wallMult = 1 + w.wallBonusPerLevel * input.wallsLevel;

  const initialAttackers = sum(attackers);
  const initialDefenders = sum(defenders);
  const routed = () => sum(attackers) < Math.max(1, initialAttackers * w.routShare);
  const at = (post: DefensePost) => defenders.filter((d) => d.post === post);
  const counts = (): DefenderCounts => ({
    wall: sum(at("wall")),
    gate: sum(at("gate")),
    fire: sum(at("fire")),
    sortie: sum(defenders.filter((d) => d.sortie)),
  });
  const killAttackers = (n: number) => {
    const before = sum(attackers);
    takeLosses(attackers, n, attackerLosses, attackers.map((a) => a.houseId));
    return before - sum(attackers);
  };
  const killDefenders = (groups: Group[], n: number) => {
    const before = sum(groups);
    takeLosses(groups, n, defenderLosses, groups.map((g) => g.houseId));
    return before - sum(groups);
  };

  const gateMaxHp = w.gateHpPerLevel * input.gateLevel;
  let gateHp = gateMaxHp;
  const rounds: SiegeRound[] = [];
  const damage: SiegeResult["damage"] = [];
  let round = 0;
  const push = (phase: SiegePhase, attackersLost: number, defendersLost: number, burned: string[] = [], saved: string[] = []) => {
    round += 1;
    rounds.push({ round, phase, attackers: sum(attackers), defenders: counts(), attackersLost, defendersLost, gateHp, burned, saved });
  };
  const hit = (targets: readonly SiegeTarget[]) => {
    for (const t of targets) damage.push({ buildingId: t.buildingId, plotId: t.plotId, level: Math.max(0, t.level - 1) });
    return targets.map((t) => t.plotId);
  };

  const start = { attackers: initialAttackers, defenders: counts() };
  const finish = (winner: SiegeWinner, breached: boolean): SiegeResult => ({
    log: { gateMaxHp, start, rounds, winner, breached },
    winner,
    attackerLosses,
    defenderLosses,
    damage,
  });

  // 1. The sortie: defenders who chose it fight the besiegers in the field.
  const sortie = defenders.filter((d) => d.sortie);
  for (let i = 0; i < w.sortieRounds && sum(sortie) > 0 && !routed(); i++) {
    const killedA = Math.min(sum(attackers), hits(sum(sortie) * defenseMult));
    const killedD = Math.min(sum(sortie), hits(sum(attackers) * attackMult));
    push("sortie", killAttackers(killedA), killDefenders(sortie, killedD));
  }
  if (routed()) return finish("defenders", false);

  // 2. Rural plots at the gate have no protection.
  if (input.rural.length > 0) push("ravage", 0, 0, hit(input.rural));

  // 3. The assault on the gate, under fire from the wall.
  let assaultRounds = 0;
  while (gateHp > 0) {
    if (assaultRounds >= w.maxRounds) return finish("defenders", false);
    assaultRounds += 1;
    const onWalls = [...at("wall"), ...at("gate")];
    const wallMen = sum(at("wall"));
    const gateMen = sum(at("gate"));
    const before = sum(attackers);
    const killedA = Math.min(before, hits((wallMen * wallMult + gateMen) * defenseMult));
    const killedD = Math.min(sum(onWalls), hits(before * attackMult * w.wallCover));
    const blows = Math.max(0, Math.round(before * w.gateDamagePerMan * attackMult - gateMen * w.gateBlockPerMan));
    gateHp = Math.max(0, gateHp - blows);
    push("gate", killAttackers(killedA), killDefenders(onWalls, killedD));
    if (routed()) return finish("defenders", false);
  }

  // 4. Inside: the attackers fight whoever is left and set the buildings nearest the gate on fire.
  const queue = [...input.city];
  for (;;) {
    // The city falls when nobody is left to defend it, or when the survivors give up.
    if (sum(defenders) <= Math.floor(initialDefenders * w.defenderYieldShare)) return finish("attackers", true);
    if (assaultRounds >= w.maxRounds) return finish("defenders", true);
    assaultRounds += 1;
    const fighters = sum(at("wall")) + sum(at("gate"));
    const fireMen = sum(at("fire"));
    const before = sum(attackers);
    const killedA = Math.min(before, hits((fighters + fireMen * w.fireCombat) * defenseMult));
    // Nobody dies past the point of giving up: the rest of the defenders surrender instead.
    const yieldAt = Math.floor(initialDefenders * w.defenderYieldShare);
    const killedD = Math.min(Math.max(0, sum(defenders) - yieldAt), hits(before * attackMult));
    const fires = queue.splice(0, w.burnPerRound);
    const putOut = Math.min(fires.length, whole(fireMen * w.firesPutOutPerMan));
    const saved = fires.slice(0, putOut).map((t) => t.plotId);
    const burned = hit(fires.slice(putOut));
    push("city", killAttackers(killedA), killDefenders(defenders, killedD), burned, saved);
    if (routed()) return finish("defenders", true);
  }
}

/** A building of the besieged city with where it stands. */
export interface BuildingOnPlot {
  buildingId: string;
  plotId: string;
  level: number;
  x: number;
  y: number;
  kind: PlotKind;
  /** The gate nearest to the plot. */
  gate: GateSide;
}

/**
 * The buildings a siege through `gate` reaches, in order (rule: first the rural plots at that gate,
 * then the gate, then the buildings closest to it).
 */
export function siegeTargets(
  layout: CityLayout,
  gate: GateSide,
  buildings: readonly BuildingOnPlot[],
): { rural: SiegeTarget[]; city: SiegeTarget[] } {
  const rect = layout.gates.find((g) => g.side === gate)?.rect;
  if (!rect) throw new Error(`Gate ${gate} missing in the layout`);
  const gx = rect.x + rect.w / 2;
  const gy = rect.y + rect.h / 2;
  const distance = (b: BuildingOnPlot) => Math.hypot(b.x + 0.5 - gx, b.y + 0.5 - gy);
  const order = (a: BuildingOnPlot, b: BuildingOnPlot) =>
    distance(a) - distance(b) || a.y - b.y || a.x - b.x || a.buildingId.localeCompare(b.buildingId);
  const target = (b: BuildingOnPlot): SiegeTarget => ({ buildingId: b.buildingId, plotId: b.plotId, level: b.level });
  return {
    rural: buildings.filter((b) => b.kind === "rural" && b.gate === gate).toSorted(order).map(target),
    city: buildings.filter((b) => b.kind === "city").toSorted(order).map(target),
  };
}
