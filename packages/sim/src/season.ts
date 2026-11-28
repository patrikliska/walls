/**
 * A headless season with bots. Everything gameplay-related comes from `@hradby/rules`: the same economy,
 * construction, recruiting, siege and ranking functions the server uses. What lives here is only bot behaviour
 * (what to build, when to trade, when to attack) and a simplified council and market; the server is not involved.
 * The simulation steps through time hour by hour; it is deterministic for a given seed.
 */
import {
  BALANCE,
  DEFENSE_POSTS,
  GATE_SIDES,
  RESOURCE_IDS,
  afterUpkeep,
  availableWorkers,
  completeConstruction,
  computeFlows,
  credit,
  debit,
  fortificationCost,
  fortificationTime,
  generateCityLayout,
  isProtected,
  levelCost,
  mapDistance,
  marchDuration,
  rankCities,
  recruit,
  recruitCost,
  seededRandom,
  seize,
  settle,
  sharedBuildingCost,
  sharedBuildingTime,
  siegeTargets,
  simulateSiege,
  sitePosition,
  splitLoot,
  startConstruction,
  startUpgrade,
  startingHouseState,
  storageCapacity,
  totalResidents,
  withResources,
  type BuildingType,
  type CityLayout,
  type DefensePost,
  type DistrictIndex,
  type FortificationTarget,
  type GateSide,
  type HouseState,
  type PlotKind,
  type RankedCity,
  type ResourceId,
  type SharedBuildingType,
} from "@hradby/rules";

const HOUR = BALANCE.time.HOUR_MS;
const DAY = BALANCE.time.DAY_MS;

// ---- Bot parameters (behaviour, not gameplay; tuned for the simulation only)

type Role = "farmer" | "lumber" | "smith";
/** Roles by house index; more farmers because everybody eats bread. */
const ROLES: Role[] = ["farmer", "lumber", "smith", "farmer", "lumber", "farmer", "smith", "farmer"];
/** What each role builds, in order; later entries wait until the earlier ones stand. */
const PLAN: Record<Role, BuildingType[]> = {
  farmer: ["field", "mill", "bakery", "field", "field", "warehouse"],
  lumber: ["sawmill", "quarry", "warehouse", "sawmill", "home"],
  smith: ["mine", "smelter", "armory", "mine", "quarry", "home"],
};
/** Silver per unit the bots trade at. */
const PRICES: Record<ResourceId, number> = {
  grain: 1, wood: 1, stone: 1, ore: 2, flour: 2, bread: 3, iron: 4, weapons: 8, silver: 1,
};
/** Hours of bread a house keeps in stock and buys up to. */
const BREAD_BUFFER_HOURS = 12;
/** Share of residents bots keep under arms. */
const RETINUE_SHARE = 0.3;
/** Share of its men a house sends on a campaign. */
const PLEDGE_SHARE = 0.7;
/** A city attacks when its army is this many times stronger than the target's defense. */
const ATTACK_RATIO = 1.1;
const MIN_ARMY = 10;
/** Every this many days the council grants each house one more plot. */
const PLOT_GRANT_DAYS = 7;

// ---- State

interface SimPlot {
  id: string;
  x: number;
  y: number;
  kind: PlotKind;
  gate: GateSide;
  district: DistrictIndex;
  owner: string | null;
  /** A shared building stands here. */
  shared: boolean;
}

interface SimHouse {
  id: string;
  name: string;
  cityId: string;
  role: Role;
  district: DistrictIndex;
  post: DefensePost;
  state: HouseState;
  battle: number;
  hungryHours: number;
  cappedHours: number;
}

interface SharedBuilding {
  type: SharedBuildingType;
  level: number;
  completesAt: number | null;
}

interface Campaign {
  attacker: string;
  target: string;
  gate: GateSide;
  phase: "mustering" | "marching" | "besieging" | "returning";
  at: number;
  march: number;
  men: Map<string, number>;
  survivors: Map<string, number>;
  loot: Record<ResourceId, number> | null;
  seed: number;
}

interface SimCity {
  id: string;
  name: string;
  site: number;
  houses: SimHouse[];
  plots: Map<string, SimPlot>;
  treasury: Record<ResourceId, number>;
  walls: number;
  gates: Record<GateSide, number>;
  shared: SharedBuilding[];
  fortWork: { target: FortificationTarget; completesAt: number } | null;
  overlord: string | null;
  vassalSince: number | null;
  /** When the city was last besieged, for the protection that follows. */
  lastSiegeAt: number | null;
}

export interface SeasonOptions {
  seed: number;
  startAt: number;
  cities?: number;
  /** Houses per city; by default each city gets between 4 and 12, drawn from the seed. */
  housesPerCity?: number;
  /** Defaults to the season length from the balance. */
  durationMs?: number;
}

export interface Snapshot {
  day: number;
  /** Per house, averaged. */
  buildings: number;
  buildingLevels: number;
  residents: number;
  retinue: number;
  /** Per city, averaged: all treasury goods summed. */
  treasury: number;
  wallsLevel: number;
}

export interface SeasonResult {
  seed: number;
  startAt: number;
  endAt: number;
  ranking: RankedCity[];
  snapshots: Snapshot[];
  economy: {
    /** Share of house-hours with too little bread. */
    hungryShare: number;
    /** Share of house-hours with some resource at the storage cap. */
    cappedShare: number;
    /** Day the first armory was finished, or null. */
    firstArmoryDay: number | null;
    /** Goods traded between bots, all resources summed. */
    traded: number;
  };
  war: {
    campaigns: number;
    sieges: number;
    attackerWins: number;
    firstSiegeDay: number | null;
    /** Average men per besieging army. */
    avgArmy: number;
    /** Average share of the defenders' men lost per siege. */
    avgDefenderLossShare: number;
    /** Times a city became someone's vassal or was freed. */
    vassalChanges: number;
  };
}

const SNAPSHOT_DAYS = [1, 7, 14, 28, 42, 56];

function freePlots(city: SimCity, district: DistrictIndex, kind: PlotKind, layout: CityLayout): SimPlot[] {
  const center = layout.size / 2;
  const distance = (p: SimPlot) => Math.max(Math.abs(p.x + 0.5 - center), Math.abs(p.y + 0.5 - center));
  return [...city.plots.values()]
    .filter((p) => p.district === district && p.kind === kind && p.owner === null && !p.shared)
    .toSorted((a, b) => distance(a) - distance(b) || a.y - b.y || a.x - b.x);
}

export function simulateSeason(options: SeasonOptions): SeasonResult {
  const random = seededRandom(options.seed);
  const startAt = options.startAt;
  const endAt = startAt + (options.durationMs ?? BALANCE.season.durationMs);
  const layout = generateCityLayout();
  const cityCount = options.cities ?? 4;

  let nextId = 0;
  const id = (prefix: string) => `${prefix}${++nextId}`;

  // ---- Setup: cities on the first sites, houses spread over the districts like the server does.
  const cities: SimCity[] = [];
  for (let c = 0; c < cityCount; c++) {
    const cityId = `c${c}`;
    const plots = new Map<string, SimPlot>(
      layout.plots.map((p) => [`${cityId}:${p.x},${p.y}`, { id: `${cityId}:${p.x},${p.y}`, ...p, owner: null, shared: false }]),
    );
    const city: SimCity = {
      id: cityId,
      name: `Město ${c + 1}`,
      site: c,
      houses: [],
      plots,
      treasury: withResources({}),
      walls: BALANCE.fortifications.startLevel,
      gates: Object.fromEntries(GATE_SIDES.map((g) => [g, BALANCE.fortifications.startLevel])) as Record<GateSide, number>,
      shared: [],
      fortWork: null,
      overlord: null,
      vassalSince: null,
      lastSiegeAt: null,
    };
    const housesHere = options.housesPerCity ?? 4 + Math.floor(random() * 9);
    for (let h = 0; h < housesHere; h++) {
      const district = (h % 4) as DistrictIndex;
      const houseId = id("h");
      const cityPlots = freePlots(city, district, "city", layout).slice(0, BALANCE.house.startingCityPlots);
      const ruralPlots = freePlots(city, district, "rural", layout).slice(0, BALANCE.house.startingRuralPlots);
      for (const p of [...cityPlots, ...ruralPlots]) p.owner = houseId;
      const state = startingHouseState(
        startAt,
        cityPlots.map((p) => p.id),
        BALANCE.house.startingBuildings.map(() => id("b")),
        BALANCE.treasury.defaultTaxRate,
      );
      city.houses.push({
        id: houseId,
        name: `Rod ${houseId}`,
        cityId,
        role: ROLES[h % ROLES.length] ?? "farmer",
        district,
        post: (["wall", "wall", "gate", "fire"] as const)[h % 4] ?? DEFENSE_POSTS[0],
        state,
        battle: 0,
        hungryHours: 0,
        cappedHours: 0,
      });
    }
    cities.push(city);
  }
  const cityById = new Map(cities.map((c) => [c.id, c]));
  const allHouses = () => cities.flatMap((c) => c.houses);
  const levels = (city: SimCity, type: SharedBuildingType) =>
    city.shared.filter((s) => s.type === type).reduce((total, s) => total + s.level, 0);

  const metrics = {
    houseHours: 0,
    traded: 0,
    firstArmoryDay: null as number | null,
    campaigns: 0,
    sieges: 0,
    attackerWins: 0,
    firstSiegeDay: null as number | null,
    armies: [] as number[],
    defenderLossShares: [] as number[],
    vassalChanges: 0,
  };
  const snapshots: Snapshot[] = [];
  const campaigns: Campaign[] = [];
  const dayOf = (t: number) => Math.floor((t - startAt) / DAY);

  // ---- Bots: what a house builds next

  /** Tries the house's next step; returns the cost it is saving up for, if any. */
  function act(house: SimHouse, city: SimCity, t: number): Record<ResourceId, number> | null {
    const s = house.state;
    if (s.buildings.some((b) => b.status !== "active")) return null;
    const plan = PLAN[house.role];
    const owned = (type: BuildingType) => s.buildings.filter((b) => b.type === type);
    const flows = computeFlows(s, s.resources);
    const shortOfWorkers = flows.buildings.some((b) => b.staffing < 1) || availableWorkers(s) < 2;

    const tryBuild = (type: BuildingType, kind: PlotKind) => {
      const plot = [...city.plots.values()].find(
        (p) => p.owner === house.id && p.kind === kind && !s.buildings.some((b) => b.plotId === p.id),
      );
      if (!plot) return "no_plot" as const;
      const result = startConstruction(s, { plot: { id: plot.id, kind, ownedByHouse: true }, type, buildingId: id("b") }, t);
      if (result.ok) {
        house.state = result.value.house;
        return "done" as const;
      }
      return result.error === "not_enough_resources" ? levelCost(type, 1) : ("no_plot" as const);
    };
    const tryUpgrade = (type: BuildingType) => {
      const target = owned(type)
        .filter((b) => b.level < BALANCE.levels.max)
        .toSorted((a, b) => a.level - b.level)[0];
      if (!target) return "no_plot" as const;
      const result = startUpgrade(s, target.id, t);
      if (result.ok) {
        house.state = result.value.house;
        return "done" as const;
      }
      return result.error === "not_enough_resources" ? levelCost(type, target.level + 1) : ("no_plot" as const);
    };

    const steps: (() => "done" | "no_plot" | Record<ResourceId, number>)[] = [];
    if (shortOfWorkers) {
      steps.push(() => tryUpgrade("home"), () => tryBuild("home", "city"));
    }
    // Missing buildings of the plan first, in order, then upgrades from the lowest level.
    steps.push(
      ...plan.map((type, i) => () =>
        owned(type).length < plan.slice(0, i + 1).filter((x) => x === type).length
          ? tryBuild(type, BALANCE.buildings[type].plotKind)
          : ("no_plot" as const),
      ),
    );
    const upgradeOrder = [...new Set([...plan, "home" as BuildingType])]
      .filter((type) => owned(type).length > 0)
      .toSorted((a, b) => Math.min(...owned(a).map((x) => x.level)) - Math.min(...owned(b).map((x) => x.level)));
    steps.push(...upgradeOrder.map((type) => () => tryUpgrade(type)));

    for (const step of steps) {
      const outcome = step();
      if (outcome === "done") return null;
      if (outcome === "no_plot") continue;
      // A cost that does not fit into storage needs a (bigger) warehouse first.
      const capacity = storageCapacity(house.state);
      if (RESOURCE_IDS.some((r) => r !== "silver" && outcome[r] > capacity)) {
        for (const warehouseStep of [() => tryUpgrade("warehouse"), () => tryBuild("warehouse", "city")]) {
          const w = warehouseStep();
          if (w === "done") return null;
          if (w !== "no_plot") return w;
        }
        continue;
      }
      return outcome;
    }
    return null;
  }

  // ---- Market: a city stock at fixed prices stands in for players who set prices so that trade clears.
  // Sellers hand in their surplus and are paid at once; buyers take what they need while the stock lasts.

  const markets = new Map<string, Record<ResourceId, number>>(cities.map((c) => [c.id, withResources({})]));

  function trade(city: SimCity, needs: Map<string, Record<ResourceId, number> | null>, t: number) {
    const stock = markets.get(city.id) ?? withResources({});
    const demand = (h: SimHouse, r: ResourceId) => {
      const s = h.state;
      let need = (needs.get(h.id)?.[r] ?? 0) - s.resources[r];
      if (r === "bread") need = Math.max(need, totalResidents(s) * BALANCE.economy.breadPerResidentPerHour * BREAD_BUFFER_HOURS - s.resources.bread);
      if (r === "weapons") {
        const missing = Math.max(0, Math.floor(totalResidents(s) * RETINUE_SHARE) - s.retinue - s.away);
        need = Math.max(need, recruitCost(missing).weapons - s.resources.weapons);
      }
      return Math.max(0, Math.floor(need));
    };
    const reserve = (h: SimHouse, r: ResourceId) => {
      const s = h.state;
      // What it saves for, its own bread for the buffer hours, inputs of its workshops for a few hours.
      let keep = needs.get(h.id)?.[r] ?? 0;
      if (r === "bread") keep += totalResidents(s) * BALANCE.economy.breadPerResidentPerHour * BREAD_BUFFER_HOURS;
      else keep += computeFlows(s, s.resources).consumption[r] * 4;
      if (r === "weapons") keep += recruitCost(Math.max(0, Math.floor(totalResidents(s) * RETINUE_SHARE) - s.retinue - s.away)).weapons;
      return keep;
    };
    for (const h of city.houses) {
      for (const r of RESOURCE_IDS) {
        if (r === "silver") continue;
        const q = Math.floor(h.state.resources[r] - reserve(h, r));
        if (q <= 0) continue;
        h.state = credit(debit(h.state, { [r]: q }), { silver: q * PRICES[r] });
        stock[r] += q;
        metrics.traded += q;
      }
    }
    // Buyers take turns, starting with a different house every hour.
    const offset = Math.floor((t - startAt) / HOUR) % city.houses.length;
    const order = [...city.houses.slice(offset), ...city.houses.slice(0, offset)];
    for (const h of order) {
      for (const r of RESOURCE_IDS) {
        if (r === "silver") continue;
        const room = Math.floor(storageCapacity(h.state) - h.state.resources[r]);
        const q = Math.min(demand(h, r), Math.floor(stock[r]), Math.floor(h.state.resources.silver / PRICES[r]), room);
        if (q <= 0) continue;
        h.state = credit(debit(h.state, { silver: q * PRICES[r] }), { [r]: q });
        stock[r] -= q;
      }
    }
    // Goods nobody bought spoil slowly, so the stock does not grow without end.
    for (const r of RESOURCE_IDS) stock[r] *= 0.99;
  }

  // ---- Council: shared buildings, fortifications and plot grants

  function council(city: SimCity, t: number) {
    for (const s of city.shared) {
      if (s.completesAt !== null && s.completesAt <= t) {
        s.level += 1;
        s.completesAt = null;
      }
    }
    if (city.fortWork && city.fortWork.completesAt <= t) {
      const target = city.fortWork.target;
      if (target === "walls") city.walls += 1;
      else city.gates[target] += 1;
      city.fortWork = null;
    }
    const busy = city.fortWork !== null || city.shared.some((s) => s.completesAt !== null);
    if (busy) return;

    const pay = (cost: Record<ResourceId, number>) => {
      if (!RESOURCE_IDS.every((r) => city.treasury[r] + 1e-6 >= cost[r])) return false;
      for (const r of RESOURCE_IDS) city.treasury[r] -= cost[r];
      return true;
    };
    // Barracks, then a granary, then the walls and the weakest gate in turn; upgrades of shared buildings last.
    for (const type of ["barracks", "granary"] as const) {
      if (city.shared.some((s) => s.type === type)) continue;
      if (pay(sharedBuildingCost(type, 1))) {
        const plot = [...city.plots.values()].find((p) => p.kind === "city" && p.owner === null && !p.shared);
        if (plot) plot.shared = true;
        city.shared.push({ type, level: 0, completesAt: t + sharedBuildingTime(type, 1) });
      }
      return;
    }
    const gate = GATE_SIDES.toSorted((a, b) => city.gates[a] - city.gates[b])[0] ?? "north";
    const target: FortificationTarget = city.walls <= city.gates[gate] ? "walls" : gate;
    const level = (target === "walls" ? city.walls : city.gates[target]) + 1;
    if (level <= BALANCE.fortifications.maxLevel && pay(fortificationCost(target, level))) {
      city.fortWork = { target, completesAt: t + fortificationTime(target, level) };
      return;
    }
    const barracks = city.shared.find((s) => s.type === "barracks" && s.level < BALANCE.levels.max);
    if (barracks && pay(sharedBuildingCost("barracks", barracks.level + 1))) {
      barracks.completesAt = t + sharedBuildingTime("barracks", barracks.level + 1);
    }
  }

  function grantPlots(city: SimCity, round: number) {
    for (const house of city.houses) {
      const kind: PlotKind = round % 2 === 0 ? "city" : "rural";
      const plot = freePlots(city, house.district, kind, layout)[0];
      if (plot) plot.owner = house.id;
    }
  }

  // ---- War

  const strengthOf = (city: SimCity, men: number) => men * (1 + BALANCE.war.barracksBonusPerLevel * levels(city, "barracks"));
  const defenseOf = (city: SimCity) =>
    city.houses.reduce((total, h) => total + h.state.retinue, 0) *
    (1 + BALANCE.war.wallBonusPerLevel * city.walls) *
    (1 + BALANCE.war.barracksBonusPerLevel * levels(city, "barracks"));
  const marchBetween = (a: SimCity, b: SimCity) => marchDuration(mapDistance(sitePosition(a.site), sitePosition(b.site)));

  function considerCampaign(city: SimCity, t: number) {
    // Like a newly founded city, every city is protected for the first days of the season.
    if (t - startAt < BALANCE.world.foundingProtectionMs) return;
    if (campaigns.some((c) => c.attacker === city.id)) return;
    const army = city.houses.reduce((total, h) => total + Math.floor(h.state.retinue * PLEDGE_SHARE), 0);
    if (army < MIN_ARMY) return;
    const targets = cities
      .filter(
        (c) =>
          c.id !== city.id &&
          c.overlord !== city.id &&
          !isProtected(null, t, c.lastSiegeAt) &&
          !campaigns.some((x) => x.target === c.id),
      )
      .map((c) => ({ c, ratio: strengthOf(city, army) / Math.max(1, defenseOf(c)) }))
      .toSorted((a, b) => b.ratio - a.ratio || a.c.site - b.c.site);
    const best = targets[0];
    if (!best || best.ratio < ATTACK_RATIO) return;
    const gate = GATE_SIDES.toSorted((a, b) => best.c.gates[a] - best.c.gates[b])[0] ?? "north";
    metrics.campaigns += 1;
    campaigns.push({
      attacker: city.id,
      target: best.c.id,
      gate,
      phase: "mustering",
      at: t + BALANCE.war.musterDurationMs,
      march: marchBetween(city, best.c),
      men: new Map(),
      survivors: new Map(),
      loot: null,
      seed: Math.floor(random() * 2 ** 31),
    });
  }

  function advanceCampaign(campaign: Campaign, t: number) {
    if (t < campaign.at) return;
    const attacker = cityById.get(campaign.attacker);
    const target = cityById.get(campaign.target);
    if (!attacker || !target) return;
    if (campaign.phase === "mustering") {
      for (const h of attacker.houses) {
        const men = Math.floor(h.state.retinue * PLEDGE_SHARE);
        if (men <= 0) continue;
        campaign.men.set(h.id, men);
        h.state = { ...h.state, retinue: h.state.retinue - men, away: h.state.away + men };
      }
      campaign.phase = "marching";
      campaign.at += campaign.march;
      return;
    }
    if (campaign.phase === "marching") {
      campaign.phase = "besieging";
      campaign.at += BALANCE.war.siegeDurationMs;
      return;
    }
    if (campaign.phase === "besieging") {
      siege(campaign, attacker, target, t);
      campaign.phase = "returning";
      campaign.at = t + campaign.march;
      return;
    }
    // Home again: survivors rejoin the retinue, the loot is split by men sent.
    const contributions = [...campaign.men].map(([houseId, men]) => ({ houseId, men }));
    const shares = campaign.loot ? splitLoot(campaign.loot, contributions) : new Map<string, Record<ResourceId, number>>();
    for (const h of attacker.houses) {
      const men = campaign.men.get(h.id) ?? 0;
      if (men === 0) continue;
      const back = { ...h.state, away: Math.max(0, h.state.away - men), retinue: h.state.retinue + (campaign.survivors.get(h.id) ?? men) };
      h.state = credit(back, shares.get(h.id) ?? {});
    }
    campaigns.splice(campaigns.indexOf(campaign), 1);
  }

  function siege(campaign: Campaign, attacker: SimCity, target: SimCity, t: number) {
    const defenders = target.houses.map((h) => ({ houseId: h.id, men: h.state.retinue, post: h.post, sortie: false }));
    const attackers = [...campaign.men].map(([houseId, men]) => ({ houseId, men }));
    const totalAttackers = attackers.reduce((a, b) => a + b.men, 0);
    const totalDefenders = defenders.reduce((a, b) => a + b.men, 0);
    // Defenders sally out when they clearly outnumber the besiegers.
    for (const d of defenders) d.sortie = totalDefenders > totalAttackers * 1.2;
    const reached = siegeTargets(
      layout,
      campaign.gate,
      target.houses.flatMap((h) =>
        h.state.buildings.map((b) => {
          const plot = target.plots.get(b.plotId);
          return {
            buildingId: b.id,
            plotId: b.plotId,
            level: b.level,
            x: plot?.x ?? 0,
            y: plot?.y ?? 0,
            kind: plot?.kind ?? ("city" as const),
            gate: plot?.gate ?? ("north" as const),
          };
        }),
      ),
    );
    const result = simulateSiege({
      seed: campaign.seed,
      attackers,
      defenders,
      attackerBarracks: levels(attacker, "barracks"),
      defenderBarracks: levels(target, "barracks"),
      wallsLevel: target.walls,
      gateLevel: target.gates[campaign.gate],
      rural: reached.rural,
      city: reached.city,
    });
    metrics.sieges += 1;
    metrics.firstSiegeDay ??= dayOf(t);
    target.lastSiegeAt = t;
    metrics.armies.push(totalAttackers);
    const lost = Object.values(result.defenderLosses).reduce((a, b) => a + b, 0);
    if (totalDefenders > 0) metrics.defenderLossShares.push(lost / totalDefenders);

    const damage = new Map(result.damage.map((d) => [d.buildingId, d.level]));
    for (const h of target.houses) {
      h.battle += h.state.retinue;
      const buildings = h.state.buildings
        .map((b) => (damage.has(b.id) ? { ...b, level: damage.get(b.id) ?? 0 } : b))
        .filter((b) => b.level > 0 || (!damage.has(b.id) && b.status !== "active"));
      h.state = { ...h.state, buildings, retinue: Math.max(0, h.state.retinue - (result.defenderLosses[h.id] ?? 0)) };
    }
    for (const [houseId, men] of campaign.men) {
      campaign.survivors.set(houseId, Math.max(0, men - (result.attackerLosses[houseId] ?? 0)));
      const house = attacker.houses.find((h) => h.id === houseId);
      if (house) house.battle += men;
    }
    if (result.winner === "attackers") {
      metrics.attackerWins += 1;
      const seized = seize(target.treasury, BALANCE.war.lootShare, levels(target, "granary"));
      campaign.loot = seized.taken;
      target.treasury = seized.left;
      metrics.vassalChanges += 1;
      if (attacker.overlord === target.id) {
        attacker.overlord = null;
        attacker.vassalSince = null;
      } else {
        target.overlord = attacker.id;
        target.vassalSince = t;
      }
    }
  }

  // ---- The season, hour by hour

  for (let t = startAt + HOUR; t <= endAt; t += HOUR) {
    const newDay = (t - startAt) % DAY === 0;
    for (const city of cities) {
      const needs = new Map<string, Record<ResourceId, number> | null>();
      for (const house of city.houses) {
        // Constructions finish at their own time, settled up to it.
        for (const b of house.state.buildings.filter((x) => x.completesAt !== null && x.completesAt <= t)) {
          const done = completeConstruction(house.state, b.id, b.completesAt ?? t);
          if (done.ok) house.state = done.value;
          if (b.type === "armory" && metrics.firstArmoryDay === null) metrics.firstArmoryDay = dayOf(t);
        }
        house.state = settle(house.state, t);
        for (const r of RESOURCE_IDS) city.treasury[r] += house.state.taxOwed[r];
        house.state = { ...house.state, taxOwed: withResources({}) };

        const flows = computeFlows(house.state, house.state.resources);
        metrics.houseHours += 1;
        if (flows.fed < 1) house.hungryHours += 1;
        const cap = storageCapacity(house.state);
        if (RESOURCE_IDS.some((r) => r !== "silver" && house.state.resources[r] >= cap - 1e-6)) house.cappedHours += 1;

        needs.set(house.id, act(house, city, t));
        // Keep a share of the residents under arms while weapons allow.
        const missing = Math.floor(totalResidents(house.state) * RETINUE_SHARE) - house.state.retinue - house.state.away;
        const affordable = Math.floor(house.state.resources.weapons / (recruitCost(1).weapons || 1));
        const men = Math.min(missing, affordable);
        if (men > 0) {
          const recruited = recruit(house.state, men, t);
          if (recruited.ok) house.state = recruited.value;
        }
      }
      trade(city, needs, t);
    }

    for (const campaign of [...campaigns]) advanceCampaign(campaign, t);

    if (newDay) {
      const day = dayOf(t);
      for (const city of cities) {
        council(city, t);
        city.treasury = afterUpkeep(city.treasury, levels(city, "granary"));
        if (day % PLOT_GRANT_DAYS === 0) grantPlots(city, day / PLOT_GRANT_DAYS);
        considerCampaign(city, t);
        // Tribute, once a day from the day of conquest.
        const lord = city.overlord ? cityById.get(city.overlord) : undefined;
        if (lord && city.vassalSince !== null && (t - city.vassalSince) % DAY < HOUR) {
          const { taken, left } = seize(city.treasury, BALANCE.war.tributeShare, levels(city, "granary"));
          city.treasury = left;
          for (const r of RESOURCE_IDS) lord.treasury[r] += taken[r];
        }
      }
      if (SNAPSHOT_DAYS.includes(day)) {
        const houses = allHouses();
        const avg = (f: (h: SimHouse) => number) => houses.reduce((a, h) => a + f(h), 0) / houses.length;
        snapshots.push({
          day,
          buildings: avg((h) => h.state.buildings.length),
          buildingLevels: avg((h) => h.state.buildings.reduce((a, b) => a + b.level, 0)),
          residents: avg((h) => totalResidents(h.state)),
          retinue: avg((h) => h.state.retinue + h.state.away),
          treasury: cities.reduce((a, c) => a + RESOURCE_IDS.reduce((x, r) => x + c.treasury[r], 0), 0) / cities.length,
          wallsLevel: cities.reduce((a, c) => a + c.walls, 0) / cities.length,
        });
      }
    }
  }

  const houses = allHouses();
  const share = (f: (h: SimHouse) => number) => houses.reduce((a, h) => a + f(h), 0) / Math.max(1, metrics.houseHours);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  return {
    seed: options.seed,
    startAt,
    endAt,
    ranking: rankCities(
      cities.map((c) => ({
        id: c.id,
        name: c.name,
        site: c.site,
        vassals: cities.filter((v) => v.overlord === c.id).length,
        houses: c.houses.map((h) => ({ id: h.id, name: h.name, produced: h.state.produced, battle: h.battle })),
      })),
    ),
    snapshots,
    economy: {
      hungryShare: share((h) => h.hungryHours),
      cappedShare: share((h) => h.cappedHours),
      firstArmoryDay: metrics.firstArmoryDay,
      traded: metrics.traded,
    },
    war: {
      campaigns: metrics.campaigns,
      sieges: metrics.sieges,
      attackerWins: metrics.attackerWins,
      firstSiegeDay: metrics.firstSiegeDay,
      avgArmy: mean(metrics.armies),
      avgDefenderLossShare: mean(metrics.defenderLossShares),
      vassalChanges: metrics.vassalChanges,
    },
  };
}
