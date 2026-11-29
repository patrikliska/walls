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
  exileTally,
  grudgeMorale,
  canGrow,
  exileStores,
  isCamp,
  loanDueAt,
  nearestFreeSite,
  paySilver,
  sellShares,
  settleLoanDue,
  transferBuildings,
  validateLoanRequest,
  buyOut,
  buyShares,
  canDeclareLord,
  cityInfluence,
  conspiracyPasses,
  dividendRate,
  influenceShare,
  lordRules,
  marketFee,
  npcEstates,
  npcLevel,
  propertyValue,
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
  rankHouses,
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
  type BuildingState,
  type BuildingType,
  type CityInfluence,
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
/** Silver a house keeps for its own needs before buying shares. */
const SHARE_RESERVE = 300;
/** On the exchange, the leading holder of an NPC house offers others this many times the current price. */
const BUYOUT_MARKUP = 1.2;
/** Ambitious houses short of silver borrow this much at a time to buy shares, paying back this much more. */
const LOAN_SUM = 1500;
const LOAN_INTEREST = 0.15;
const LOAN_TERM_DAYS = 3;
/** Lenders want pledged property worth this many times the sum (valued in silver like shares are). */
const LOAN_COVER = 1.5;
/**
 * Once a week the other houses consider exiling the strongest house of their city when it holds more than this
 * share of the city's influence without ruling it (ostracism: the worst case for a successful player). Each of
 * them votes for it unless it is ambitious itself (then it hopes to side with the strong).
 */
const EXILE_FEAR = 0.35;
const EXILE_AMBITION = 0.7;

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
  /** Share of its spare silver the house puts into NPC shares each day, 0..1: bots differ in ambition. */
  ambition: number;
  /** Cities that drove the house out, which it bears a grudge against (M8). */
  grudges: Set<string>;
}

interface SimLoan {
  cityId: string;
  borrower: string;
  lender: string;
  amount: number;
  repay: number;
  dueAt: number;
  plots: string[];
}

interface SimNpc {
  id: string;
  name: string;
  buildings: { type: BuildingType; level: number; plotId: string }[];
  /** Shares held by players' houses. */
  holders: Map<string, number>;
  takenBy: string | null;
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
  npcs: SimNpc[];
  lord: string | null;
  lordSince: number;
  /** Houses deposed as lord, until when they cannot declare themselves again. */
  lordCooldown: Map<string, number>;
  /** A camp of exiles (M8): the city they were driven from, and when they set it up (it is protected a while). */
  campOf: string | null;
  foundedAt: number | null;
}

export interface SeasonOptions {
  seed: number;
  startAt: number;
  cities?: number;
  /** Houses per city; by default each city gets between 4 and 12, drawn from the seed. */
  housesPerCity?: number;
  /** Defaults to the season length from the balance. */
  durationMs?: number;
  /** M8 rules the bots use; both on by default, off to compare with a season without them. */
  loans?: boolean;
  exile?: boolean;
  /** Share of its city's influence above which the bots exile the strongest house (default EXILE_FEAR). */
  exileFear?: number;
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
  politics: {
    sharesBought: number;
    /** Shares that changed hands between houses on the exchange. */
    sharesTraded: number;
    /** Silver paid for shares, fees included. */
    shareSilver: number;
    takeovers: number;
    /** Day of the first takeover, and the median day of all of them. */
    firstTakeoverDay: number | null;
    medianTakeoverDay: number | null;
    /** Times a house declared itself lord, and times one was deposed by a conspiracy. */
    lords: number;
    deposed: number;
    /** City-days under a lord. */
    lordDays: number;
    /** The largest share of its city's influence any house held at the end. */
    topShare: number;
  };
  debts: {
    loans: number;
    /** Silver lent, all loans summed. */
    lent: number;
    repaid: number;
    defaulted: number;
    /** Plots that passed to lenders. */
    forfeitedPlots: number;
    /** Loans made void because their lender was exiled. */
    voided: number;
  };
  exile: {
    exiles: number;
    /** Exile votes held and how many failed. */
    votes: number;
    camps: number;
    /** Camps that raised their walls, and the days after their founding they took. */
    grown: number;
    medianGrowDays: number | null;
    /** Sieges where some men bore a grudge, and how many of those the grudge side won. */
    grudgeSieges: number;
    grudgeWins: number;
    avenged: number;
    /** Average rank of exiled houses among all houses of the world at the end, 0 best .. 1 worst. */
    exileRank: number | null;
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

  /** A city with every plot of the layout; a camp (M8) has no walls, no gates and no NPC houses. */
  function createCity(site: number, name: string, campOf: string | null, t: number): SimCity {
    const cityId = `c${site}`;
    const plots = new Map<string, SimPlot>(
      layout.plots.map((p) => [`${cityId}:${p.x},${p.y}`, { id: `${cityId}:${p.x},${p.y}`, ...p, owner: null, shared: false }]),
    );
    const level = campOf ? BALANCE.camp.wallsLevel : BALANCE.fortifications.startLevel;
    const city: SimCity = {
      id: cityId,
      name,
      site,
      houses: [],
      plots,
      treasury: withResources({}),
      walls: level,
      gates: Object.fromEntries(GATE_SIDES.map((g) => [g, level])) as Record<GateSide, number>,
      shared: [],
      fortWork: null,
      overlord: null,
      vassalSince: null,
      lastSiegeAt: null,
      npcs: [],
      lord: null,
      lordSince: 0,
      lordCooldown: new Map(),
      campOf,
      foundedAt: campOf ? t : null,
    };
    if (campOf) return city;
    // The NPC houses own the plots nearest the square before any player arrives.
    for (const [i, estate] of npcEstates(layout).entries()) {
      const npcId = `${cityId}:npc${i}`;
      const buildings = estate.plots.map((p) => {
        const plotId = `${cityId}:${p.plot.x},${p.plot.y}`;
        const plot = plots.get(plotId);
        if (plot) plot.owner = npcId;
        return { type: p.type, level: p.level, plotId };
      });
      city.npcs.push({ id: npcId, name: estate.name, buildings, holders: new Map(), takenBy: null });
    }
    return city;
  }

  /** Gives a house of `city` its starting plots in the district with the fewest houses, and a fresh state. */
  function settleHouse(city: SimCity, houseId: string, t: number): { district: DistrictIndex; state: HouseState } {
    const district = ([0, 1, 2, 3] as const).reduce<DistrictIndex>(
      (best, d) => (city.houses.filter((h) => h.district === d).length < city.houses.filter((h) => h.district === best).length ? d : best),
      0,
    );
    const cityPlots = freePlots(city, district, "city", layout).slice(0, BALANCE.house.startingCityPlots);
    const ruralPlots = freePlots(city, district, "rural", layout).slice(0, BALANCE.house.startingRuralPlots);
    for (const p of [...cityPlots, ...ruralPlots]) p.owner = houseId;
    const state = startingHouseState(
      t,
      cityPlots.map((p) => p.id),
      BALANCE.house.startingBuildings.map(() => id("b")),
      BALANCE.treasury.defaultTaxRate,
    );
    return { district, state };
  }

  for (let c = 0; c < cityCount; c++) {
    const city = createCity(c, `Město ${c + 1}`, null, startAt);
    const housesHere = options.housesPerCity ?? 4 + Math.floor(random() * 9);
    for (let h = 0; h < housesHere; h++) {
      const houseId = id("h");
      const { district, state } = settleHouse(city, houseId, startAt);
      city.houses.push({
        id: houseId,
        name: `Rod ${houseId}`,
        cityId: city.id,
        role: ROLES[h % ROLES.length] ?? "farmer",
        district,
        post: (["wall", "wall", "gate", "fire"] as const)[h % 4] ?? DEFENSE_POSTS[0],
        state,
        battle: 0,
        hungryHours: 0,
        cappedHours: 0,
        ambition: random(),
        grudges: new Set(),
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
    sharesBought: 0,
    shareSilver: 0,
    takeovers: 0,
    lords: 0,
    deposed: 0,
    lordDays: 0,
    takeoverDays: [] as number[],
    sharesTraded: 0,
    loans: 0,
    lent: 0,
    repaid: 0,
    defaulted: 0,
    forfeitedPlots: 0,
    voided: 0,
    exiles: 0,
    exileVotes: 0,
    camps: 0,
    growDays: [] as number[],
    grudgeSieges: 0,
    grudgeWins: 0,
    avenged: 0,
  };
  const exiled = new Set<string>();
  const loans: SimLoan[] = [];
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
      if (target === "walls") {
        // A camp that raises its walls becomes a city, and its gates are built with them (M8).
        if (isCamp(city.walls)) {
          for (const g of GATE_SIDES) city.gates[g] = Math.max(city.gates[g], BALANCE.fortifications.startLevel);
          metrics.growDays.push((t - (city.foundedAt ?? t)) / DAY);
        }
        city.walls += 1;
      } else city.gates[target] += 1;
      city.fortWork = null;
    }
    const busy = city.fortWork !== null || city.shared.some((s) => s.completesAt !== null);
    if (busy) return;

    const pay = (cost: Record<ResourceId, number>) => {
      if (!RESOURCE_IDS.every((r) => city.treasury[r] + 1e-6 >= cost[r])) return false;
      for (const r of RESOURCE_IDS) city.treasury[r] -= cost[r];
      return true;
    };
    // A camp puts up its walls before anything else, once enough houses have joined it.
    if (isCamp(city.walls)) {
      if (canGrow(city.houses.length) && pay(fortificationCost("walls", city.walls + 1))) {
        city.fortWork = { target: "walls", completesAt: t + fortificationTime("walls", city.walls + 1) };
      }
      return;
    }
    // Barracks, then a granary, then the walls and the weakest gate in turn; upgrades of shared buildings last.
    for (const type of ["barracks", "granary", "market", "town_hall"] as const) {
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

  // ---- Politics: influence, NPC shares, the lord and the conspiracy (M7)

  let clock = startAt;
  const npcValue = (npc: SimNpc, city: SimCity) =>
    propertyValue({
      plots: npc.buildings.map((b) => city.plots.get(b.plotId)?.kind ?? "city"),
      buildings: npc.buildings.map((b) => ({ type: b.type, level: npcLevel(b.level, clock - startAt) })),
    });
  const propertyOf = (city: SimCity, h: SimHouse) =>
    propertyValue({
      plots: [...city.plots.values()].filter((p) => p.owner === h.id).map((p) => p.kind),
      buildings: h.state.buildings.filter((b) => b.level > 0),
    });
  function influenceOf(city: SimCity): CityInfluence {
    return cityInfluence({
      houses: city.houses.map((h) => ({
        id: h.id,
        property: propertyOf(city, h),
        shares: new Map(city.npcs.filter((n) => !n.takenBy).map((n) => [n.id, n.holders.get(h.id) ?? 0])),
      })),
      npcs: city.npcs.filter((n) => !n.takenBy).map((n) => ({ id: n.id, property: npcValue(n, city) })),
    });
  }
  /** Dividends follow the shares a house holds; the house is settled up to now first. */
  function refreshIncome(city: SimCity) {
    for (const h of city.houses) {
      const silver = city.npcs
        .filter((n) => !n.takenBy)
        .reduce((total, n) => total + dividendRate(npcValue(n, city), n.holders.get(h.id) ?? 0), 0);
      h.state = { ...h.state, income: { silver } };
    }
  }

  function takeOver(city: SimCity, npc: SimNpc, taker: SimHouse) {
    const payouts = buyOut(npcValue(npc, city), npc.holders, taker.id);
    for (const [houseId, silver] of payouts) {
      const holder = city.houses.find((h) => h.id === houseId);
      if (!holder) continue;
      taker.state = debit(taker.state, { silver });
      holder.state = credit(holder.state, { silver });
    }
    // The house's own buildings keep their workers first; the taken ones queue after them.
    const after = Math.max(0, ...taker.state.buildings.map((b) => b.order)) + 1;
    const buildings: BuildingState[] = npc.buildings.map((b, i) => ({
      id: id("b"),
      plotId: b.plotId,
      type: b.type,
      level: npcLevel(b.level, clock - startAt),
      status: "active",
      completesAt: null,
      order: after + i,
    }));
    for (const b of npc.buildings) {
      const plot = city.plots.get(b.plotId);
      if (plot) plot.owner = taker.id;
    }
    taker.state = { ...taker.state, buildings: [...taker.state.buildings, ...buildings] };
    npc.takenBy = taker.id;
    npc.holders.clear();
    metrics.takeovers += 1;
  }

  function politics(city: SimCity, t: number) {
    clock = t;
    let influence = influenceOf(city);
    const share = (houseId: string) => influenceShare(influence, houseId);
    // A lord who fell to half or less no longer rules; otherwise the opposition may depose them.
    if (city.lord && !lordRules(share(city.lord))) city.lord = null;
    if (city.lord) {
      const lordId = city.lord;
      const opposition = influence.voting - (influence.houses.get(lordId) ?? 0);
      if (conspiracyPasses({ yes: opposition, no: 0 }, influence, t - city.lordSince)) {
        city.lordCooldown.set(lordId, t + BALANCE.lord.cooldownMs);
        city.lord = null;
        metrics.deposed += 1;
      } else {
        metrics.lordDays += 1;
      }
    }

    if (options.loans !== false) lend(city, t);

    // Ambitious houses put spare silver into the NPC house they hold most of (aiming at a takeover).
    const fee = marketFee(levels(city, "market"));
    if (fee !== null) {
      const boughtToday = new Map<string, number>();
      for (const h of city.houses.toSorted((a, b) => b.ambition - a.ambition)) {
        let budget = Math.floor(Math.max(0, h.state.resources.silver - SHARE_RESERVE) * h.ambition);
        const open = city.npcs.filter((n) => !n.takenBy);
        const target = open.toSorted((a, b) => (b.holders.get(h.id) ?? 0) - (a.holders.get(h.id) ?? 0))[0];
        if (!target) break;
        const value = npcValue(target, city);
        let bought = 0;
        while (budget > 0 && bought < BALANCE.shares.maxPerDay) {
          const held = [...target.holders.values()].reduce((a, b) => a + b, 0);
          if (held >= BALANCE.shares.perHouse) break;
          const trade = buyShares(value, held, 1, fee, city.lord === h.id);
          const mine = (target.holders.get(h.id) ?? 0) + 1;
          const payout =
            mine === BALANCE.shares.takeover
              ? [...buyOut(value, target.holders, h.id).values()].reduce((a, b) => a + b, 0)
              : 0;
          if (trade.silver + payout > budget) break;
          budget -= trade.silver;
          h.state = debit(h.state, { silver: trade.silver });
          city.treasury.silver += trade.fee;
          target.holders.set(h.id, mine);
          bought += 1;
          metrics.shareSilver += trade.silver;
          if (mine >= BALANCE.shares.takeover) {
            metrics.takeoverDays.push(dayOf(t));
            takeOver(city, target, h);
            break;
          }
        }
        metrics.sharesBought += bought;
        boughtToday.set(h.id, bought);
      }

      // The exchange: the leading holder of each NPC house buys from less ambitious holders above the price.
      for (const npc of city.npcs.filter((n) => !n.takenBy)) {
        const [leaderId] = [...npc.holders].toSorted((a, b) => b[1] - a[1])[0] ?? [];
        const leader = city.houses.find((h) => h.id === leaderId);
        if (!leader || leader.ambition < 0.5) continue;
        const value = npcValue(npc, city);
        const held = [...npc.holders.values()].reduce((a, b) => a + b, 0);
        const price = Math.ceil(buyShares(value, held - 1, 1, fee, false).silver * BUYOUT_MARKUP);
        const sellers = city.houses
          .filter((h) => h.id !== leader.id && (npc.holders.get(h.id) ?? 0) > 0 && h.ambition < leader.ambition)
          .toSorted((a, b) => a.ambition - b.ambition);
        for (const seller of sellers) {
          let room = BALANCE.shares.maxPerDay - (boughtToday.get(leader.id) ?? 0);
          while (room > 0 && (npc.holders.get(seller.id) ?? 0) > 0) {
            const mine = (npc.holders.get(leader.id) ?? 0) + 1;
            const payout =
              mine === BALANCE.shares.takeover
                ? [...buyOut(value, npc.holders, leader.id).values()].reduce((a, b) => a + b, 0)
                : 0;
            if (leader.state.resources.silver - SHARE_RESERVE < price + payout) break;
            leader.state = debit(leader.state, { silver: price });
            seller.state = credit(seller.state, { silver: price - Math.ceil(price * fee) });
            city.treasury.silver += Math.ceil(price * fee);
            npc.holders.set(seller.id, (npc.holders.get(seller.id) ?? 0) - 1);
            npc.holders.set(leader.id, mine);
            boughtToday.set(leader.id, (boughtToday.get(leader.id) ?? 0) + 1);
            room -= 1;
            metrics.sharesTraded += 1;
            if (mine >= BALANCE.shares.takeover) {
              metrics.takeoverDays.push(dayOf(t));
              takeOver(city, npc, leader);
              break;
            }
          }
          if (npc.takenBy) break;
        }
      }
      refreshIncome(city);
      influence = influenceOf(city);
    }

    // A house above half of the city declares itself lord as soon as it may.
    if (!city.lord) {
      const townHall = levels(city, "town_hall");
      for (const h of city.houses) {
        if (canDeclareLord(share(h.id), townHall, city.lordCooldown.get(h.id) ?? null, t) === null) {
          city.lord = h.id;
          city.lordSince = t;
          metrics.lords += 1;
          break;
        }
      }
    }
  }

  // ---- Debts (M8): ambitious houses short of silver borrow from cautious rich ones, pledging plots

  const houseIn = (city: SimCity, houseId: string) => city.houses.find((h) => h.id === houseId);
  /** What a plot and its building are worth in silver, valued like shares are. */
  const plotSilver = (plot: SimPlot, owner: SimHouse) =>
    propertyValue({
      plots: [plot.kind],
      buildings: owner.state.buildings.filter((b) => b.plotId === plot.id && b.level > 0),
    }) * BALANCE.shares.silverPerPoint;

  function lend(city: SimCity, t: number) {
    if (city.npcs.every((n) => n.takenBy) || marketFee(levels(city, "market")) === null) return;
    for (const borrower of city.houses) {
      if (borrower.ambition < 0.6 || borrower.state.resources.silver >= SHARE_RESERVE + LOAN_SUM) continue;
      const pledged = new Set(loans.flatMap((l) => l.plots));
      const candidates = [...city.plots.values()]
        .filter((p) => p.owner === borrower.id && !pledged.has(p.id))
        .map((p) => ({ p, value: plotSilver(p, borrower) }))
        .toSorted((a, b) => a.value - b.value || a.p.id.localeCompare(b.p.id));
      const collateral: SimPlot[] = [];
      let cover = 0;
      for (const c of candidates) {
        if (cover >= LOAN_SUM * LOAN_COVER) break;
        collateral.push(c.p);
        cover += c.value;
      }
      if (cover < LOAN_SUM * LOAN_COVER) continue;
      const terms = { amount: LOAN_SUM, repay: Math.ceil(LOAN_SUM * (1 + LOAN_INTEREST)), termDays: LOAN_TERM_DAYS };
      const asBorrower = loans.filter((l) => l.borrower === borrower.id).length;
      if (validateLoanRequest(terms, collateral.map(() => ({ ownedByHouse: true, pledged: false })), asBorrower) !== null) continue;
      const lender = city.houses
        .filter((h) => h.id !== borrower.id && h.ambition < 0.5 && h.state.resources.silver >= SHARE_RESERVE + LOAN_SUM)
        .toSorted((a, b) => b.state.resources.silver - a.state.resources.silver)[0];
      if (!lender) continue;
      const paid = paySilver(lender.state, borrower.state, terms.amount, t);
      if (!paid.ok) continue;
      lender.state = paid.payer;
      borrower.state = paid.payee;
      loans.push({
        cityId: city.id,
        borrower: borrower.id,
        lender: lender.id,
        amount: terms.amount,
        repay: terms.repay,
        dueAt: loanDueAt(t, terms.termDays),
        plots: collateral.map((p) => p.id),
      });
      metrics.loans += 1;
      metrics.lent += terms.amount;
    }
  }

  /** The lender takes the pledged plots with what stands on them. */
  function forfeit(city: SimCity, loan: SimLoan, t: number) {
    const borrower = houseIn(city, loan.borrower);
    const lender = houseIn(city, loan.lender);
    if (!borrower || !lender) return;
    const plots = new Set(loan.plots.filter((id) => city.plots.get(id)?.owner === borrower.id));
    const moved = transferBuildings(borrower.state, lender.state, plots, t);
    borrower.state = moved.from;
    lender.state = moved.to;
    for (const id of plots) {
      const plot = city.plots.get(id);
      if (plot) plot.owner = lender.id;
    }
    metrics.forfeitedPlots += plots.size;
    metrics.defaulted += 1;
  }

  function loansDue(t: number) {
    for (const loan of loans.filter((l) => l.dueAt <= t)) {
      loans.splice(loans.indexOf(loan), 1);
      const city = cityById.get(loan.cityId);
      const borrower = city && houseIn(city, loan.borrower);
      const lender = city && houseIn(city, loan.lender);
      if (!city || !borrower || !lender) continue;
      const due = settleLoanDue(borrower.state, lender.state, loan.repay, t);
      if (due.outcome === "repaid") {
        borrower.state = due.borrower;
        lender.state = due.lender;
        metrics.repaid += 1;
      } else forfeit(city, loan, t);
    }
  }

  // ---- Exile (M8): the city drives a house out; it sets up a camp and bears a grudge

  function considerExile(city: SimCity, t: number) {
    if (city.houses.length < 4) return;
    const influence = influenceOf(city);
    const target = city.houses
      .filter((h) => h.id !== city.lord)
      .toSorted((a, b) => influenceShare(influence, b.id) - influenceShare(influence, a.id) || a.id.localeCompare(b.id))[0];
    if (!target || influenceShare(influence, target.id) <= (options.exileFear ?? EXILE_FEAR) || target.state.away > 0) return;
    const votes = city.houses.map((h) => ({
      houseId: h.id,
      choice: h.id !== target.id && h.ambition < EXILE_AMBITION ? ("yes" as const) : ("no" as const),
    }));
    metrics.exileVotes += 1;
    if (exileTally(votes, influence).passed) exile(city, target, t);
  }

  function exile(city: SimCity, house: SimHouse, t: number) {
    let camp = cities.find((c) => c.campOf === city.id && isCamp(c.walls) && c.houses.length < BALANCE.city.maxHouses);
    if (!camp) {
      const site = nearestFreeSite(city.site, new Set(cities.map((c) => c.site)));
      if (site === null) return;
      camp = createCity(site, `Tábor ${house.name}`, city.id, t);
      cities.push(camp);
      cityById.set(camp.id, camp);
      markets.set(camp.id, withResources({}));
      metrics.camps += 1;
    }
    // Its NPC shares are sold back at the current price.
    const fee = marketFee(levels(city, "market")) ?? 0;
    for (const npc of city.npcs.filter((n) => !n.takenBy)) {
      const count = npc.holders.get(house.id) ?? 0;
      if (count <= 0) continue;
      const held = [...npc.holders.values()].reduce((a, b) => a + b, 0);
      const trade = sellShares(npcValue(npc, city), held, count, fee);
      house.state = credit(house.state, { silver: trade.silver });
      city.treasury.silver += trade.fee;
      npc.holders.delete(house.id);
    }
    // Loans it owes are forfeited, loans it lent are void.
    for (const loan of loans.filter((l) => l.cityId === city.id && (l.borrower === house.id || l.lender === house.id))) {
      loans.splice(loans.indexOf(loan), 1);
      if (loan.borrower === house.id) forfeit(city, loan, t);
      else metrics.voided += 1;
    }
    for (const p of city.plots.values()) if (p.owner === house.id) p.owner = null;
    city.houses.splice(city.houses.indexOf(house), 1);
    refreshIncome(city);
    // It starts over in the camp with its stores, its men and its record.
    const before = settle(house.state, t);
    const { district, state } = settleHouse(camp, house.id, t);
    house.state = { ...state, resources: exileStores(before.resources), retinue: before.retinue, produced: before.produced };
    house.cityId = camp.id;
    house.district = district;
    house.grudges.add(city.id);
    // A camp needs stone and wood for its walls: its first exile turns to the sawmill and the quarry, and with
    // too few homes for its men it sends some of them back to work.
    if (camp.houses.length === 0) house.role = "lumber";
    const spare = house.state.retinue - Math.floor(totalResidents(house.state) * RETINUE_SHARE);
    if (spare > 0) house.state = { ...house.state, retinue: house.state.retinue - spare };
    camp.houses.push(house);
    exiled.add(house.id);
    metrics.exiles += 1;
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
    // A camp neither leads campaigns nor can be attacked until it grows into a city (M8).
    if (isCamp(city.walls)) return;
    const army = city.houses.reduce((total, h) => total + Math.floor(h.state.retinue * PLEDGE_SHARE), 0);
    if (army < MIN_ARMY) return;
    const targets = cities
      .filter(
        (c) =>
          c.id !== city.id &&
          !isCamp(c.walls) &&
          c.overlord !== city.id &&
          !isProtected(c.foundedAt, t, c.lastSiegeAt) &&
          !campaigns.some((x) => x.target === c.id),
      )
      .map((c) => {
        const morale = grudgeMorale(
          city.houses.map((h) => ({ men: Math.floor(h.state.retinue * PLEDGE_SHARE), grudge: h.grudges.has(c.id) })),
        );
        return { c, grudge: morale > 0, ratio: (strengthOf(city, army) * (1 + morale)) / Math.max(1, defenseOf(c)) };
      })
      // A city with exiles of the target among its houses goes for revenge first.
      .toSorted(
        (a, b) =>
          Number(b.grudge && b.ratio >= ATTACK_RATIO) - Number(a.grudge && a.ratio >= ATTACK_RATIO) ||
          b.ratio - a.ratio ||
          a.c.site - b.c.site,
      );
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
    const attackerMorale = grudgeMorale(
      attackers.map((a) => ({ men: a.men, grudge: houseIn(attacker, a.houseId)?.grudges.has(target.id) ?? false })),
    );
    const defenderMorale = grudgeMorale(
      defenders.map((d) => ({ men: d.men, grudge: houseIn(target, d.houseId)?.grudges.has(attacker.id) ?? false })),
    );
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
      attackerMorale,
      defenderMorale,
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
    if (attackerMorale > 0 || defenderMorale > 0) {
      metrics.grudgeSieges += 1;
      if ((result.winner === "attackers" ? attackerMorale : defenderMorale) > 0) metrics.grudgeWins += 1;
    }
    if (result.winner === "attackers") {
      metrics.attackerWins += 1;
      // The exiles who marched against the city that drove them out are avenged.
      for (const houseId of campaign.men.keys()) {
        if (houseIn(attacker, houseId)?.grudges.delete(target.id)) metrics.avenged += 1;
      }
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

    loansDue(t);
    for (const campaign of [...campaigns]) advanceCampaign(campaign, t);

    if (newDay) {
      const day = dayOf(t);
      for (const city of cities) {
        council(city, t);
        politics(city, t);
        if (options.exile !== false && day % 7 === 3) considerExile(city, t);
        // A lord's city pays the upkeep of keeping order several times over.
        const upkeeps = city.lord ? BALANCE.lord.upkeepFactor : 1;
        for (let k = 0; k < upkeeps; k++) city.treasury = afterUpkeep(city.treasury, levels(city, "granary"));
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
    politics: {
      sharesBought: metrics.sharesBought,
      sharesTraded: metrics.sharesTraded,
      shareSilver: metrics.shareSilver,
      takeovers: metrics.takeovers,
      firstTakeoverDay: metrics.takeoverDays[0] ?? null,
      medianTakeoverDay: metrics.takeoverDays.toSorted((a, b) => a - b)[Math.floor(metrics.takeoverDays.length / 2)] ?? null,
      lords: metrics.lords,
      deposed: metrics.deposed,
      lordDays: metrics.lordDays,
      topShare: Math.max(
        0,
        // Cities of a few houses (camps) say nothing about concentration.
        ...cities.filter((c) => c.houses.length >= 3).map((c) => {
          const influence = influenceOf(c);
          return Math.max(0, ...c.houses.map((h) => influenceShare(influence, h.id)));
        }),
      ),
    },
    debts: {
      loans: metrics.loans,
      lent: metrics.lent,
      repaid: metrics.repaid,
      defaulted: metrics.defaulted,
      forfeitedPlots: metrics.forfeitedPlots,
      voided: metrics.voided,
    },
    exile: {
      exiles: metrics.exiles,
      votes: metrics.exileVotes,
      camps: metrics.camps,
      grown: metrics.growDays.length,
      medianGrowDays: metrics.growDays.toSorted((x, y) => x - y)[Math.floor(metrics.growDays.length / 2)] ?? null,
      grudgeSieges: metrics.grudgeSieges,
      grudgeWins: metrics.grudgeWins,
      avenged: metrics.avenged,
      exileRank: exiled.size
        ? mean(
            [...exiled].map((houseId) => {
              const ranked = rankHouses(
                allHouses().map((h) => ({ id: h.id, name: h.name, produced: h.state.produced, battle: h.battle })),
              );
              const rank = ranked.find((h) => h.id === houseId)?.rank ?? 1;
              return ranked.length > 1 ? (rank - 1) / (ranked.length - 1) : 0;
            }),
          )
        : null,
    },
  };
}
