/**
 * Every game constant lives here (architecture rule 5).
 * All values are first guesses; tuning happens in M6 with the simulator.
 * Rates are per hour, durations in milliseconds, both in game time (see SPEED).
 */

/**
 * Game time runs this many times faster than real time: a game hour lasts 15 real minutes, the 8-week season
 * 14 real days. Every duration and every rate here is in game time, so the game itself plays the same at any
 * speed; only the calendar shrinks. Clients show rates per real hour.
 */
const SPEED = 4;
const MINUTE_MS = 60_000 / SPEED;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const RESOURCE_IDS = [
  "grain",
  "wood",
  "stone",
  "ore",
  "flour",
  "bread",
  "iron",
  "weapons",
  "silver",
] as const;
export type ResourceId = (typeof RESOURCE_IDS)[number];

export const BUILDING_TYPES = [
  "field",
  "sawmill",
  "quarry",
  "mine",
  "home",
  "mill",
  "bakery",
  "smelter",
  "armory",
  "warehouse",
] as const;
export type BuildingType = (typeof BUILDING_TYPES)[number];

/** Buildings owned by the whole city, paid from the treasury. */
export const SHARED_BUILDING_TYPES = ["town_hall", "granary", "market", "barracks"] as const;
export type SharedBuildingType = (typeof SHARED_BUILDING_TYPES)[number];

export interface SharedBuildingDefinition {
  /** Cost of level 1, paid from the treasury; higher levels multiply it by `levels.costGrowth`. */
  cost: ResourceAmounts;
  buildTimeMs: number;
}

export type PlotKind = "city" | "rural";
export type ResourceAmounts = Partial<Record<ResourceId, number>>;

export interface BuildingDefinition {
  /** Which kind of plot the building stands on. */
  plotKind: PlotKind;
  /** Cost of level 1; higher levels multiply it by `levels.costGrowth`. */
  cost: ResourceAmounts;
  /** Build time of level 1; higher levels multiply it by `levels.timeGrowth`. */
  buildTimeMs: number;
  /** Workers per level. */
  workers: number;
  /** Consumption per hour per level at full staffing. */
  inputs: ResourceAmounts;
  /** Production per hour per level at full staffing. */
  outputs: ResourceAmounts;
  /** Residents per level (homes). */
  residents: number;
  /** Extra storage per resource per level (warehouses). */
  storage: number;
}

export const BALANCE = {
  time: { SPEED, MINUTE_MS, HOUR_MS, DAY_MS },
  city: {
    maxHouses: 50,
    districts: 4,
    gates: 4,
    /** Side of the walled city grid in plots. */
    innerSize: 16,
    /** Width of the cross streets running from the square to the gates. */
    streetWidth: 2,
    /** Side of the central square. */
    squareSize: 4,
    /** Width of the rural band outside the walls in plots. */
    ruralBand: 3,
    /**
     * The layout of new worlds (M9): the walled area divided into blocks of plots separated by narrow lanes.
     * (innerSize - streetWidth) / 2 must be a multiple of blockSize.
     */
    blocks: {
      innerSize: 20,
      blockSize: 3,
    },
  },
  house: {
    startingCityPlots: 3,
    startingRuralPlots: 2,
    startingRetinue: 4,
    startingResources: {
      grain: 50,
      wood: 250,
      stone: 120,
      bread: 60,
      silver: 100,
    } satisfies ResourceAmounts,
    startingBuildings: ["home"] satisfies readonly BuildingType[],
    constructionSlots: 1,
  },
  economy: {
    baseStorage: 500,
    /** Silver has no storage limit. */
    uncappedResources: ["silver"] satisfies readonly ResourceId[],
    breadPerResidentPerHour: 0.5,
  },
  levels: {
    max: 5,
    costGrowth: 2,
    timeGrowth: 2,
  },
  buildings: {
    field: {
      plotKind: "rural",
      cost: { wood: 30 },
      buildTimeMs: 5 * MINUTE_MS,
      workers: 2,
      inputs: {},
      outputs: { grain: 30 },
      residents: 0,
      storage: 0,
    },
    sawmill: {
      plotKind: "rural",
      cost: { wood: 20, stone: 10 },
      buildTimeMs: 5 * MINUTE_MS,
      workers: 2,
      inputs: {},
      outputs: { wood: 25 },
      residents: 0,
      storage: 0,
    },
    quarry: {
      plotKind: "rural",
      cost: { wood: 40 },
      buildTimeMs: 8 * MINUTE_MS,
      workers: 3,
      inputs: {},
      outputs: { stone: 20 },
      residents: 0,
      storage: 0,
    },
    mine: {
      plotKind: "rural",
      cost: { wood: 50, stone: 20 },
      buildTimeMs: 12 * MINUTE_MS,
      workers: 3,
      inputs: {},
      outputs: { ore: 15 },
      residents: 0,
      storage: 0,
    },
    home: {
      plotKind: "city",
      cost: { wood: 40, stone: 20 },
      buildTimeMs: 10 * MINUTE_MS,
      workers: 0,
      inputs: {},
      outputs: {},
      residents: 12,
      storage: 0,
    },
    mill: {
      plotKind: "city",
      cost: { wood: 60, stone: 30 },
      buildTimeMs: 15 * MINUTE_MS,
      workers: 2,
      inputs: { grain: 30 },
      outputs: { flour: 30 },
      residents: 0,
      storage: 0,
    },
    bakery: {
      plotKind: "city",
      cost: { wood: 60, stone: 40 },
      buildTimeMs: 15 * MINUTE_MS,
      workers: 2,
      inputs: { flour: 30 },
      outputs: { bread: 30 },
      residents: 0,
      storage: 0,
    },
    smelter: {
      plotKind: "city",
      cost: { wood: 80, stone: 60 },
      buildTimeMs: 20 * MINUTE_MS,
      workers: 3,
      inputs: { ore: 20 },
      outputs: { iron: 10 },
      residents: 0,
      storage: 0,
    },
    armory: {
      plotKind: "city",
      cost: { wood: 100, stone: 60, iron: 20 },
      buildTimeMs: 30 * MINUTE_MS,
      workers: 3,
      inputs: { iron: 10 },
      outputs: { weapons: 5 },
      residents: 0,
      storage: 0,
    },
    warehouse: {
      plotKind: "city",
      cost: { wood: 80, stone: 80 },
      buildTimeMs: 20 * MINUTE_MS,
      workers: 1,
      inputs: {},
      outputs: {},
      residents: 0,
      storage: 500,
    },
  } satisfies Record<BuildingType, BuildingDefinition>,
  treasury: {
    defaultTaxRate: 0.15,
    /**
     * Share of the treasury, above what its granaries keep safe, spent on the city's upkeep once a day. Without it
     * the treasury piled up all season (half a million goods per city in the simulations) and inflated loot.
     */
    upkeepShare: 0.05,
    upkeepIntervalMs: DAY_MS,
  },
  market: {
    /** Prices are whole silver per unit. */
    minPrice: 1,
    maxPrice: 10_000,
    maxQuantity: 100_000,
    maxOpenOrdersPerHouse: 20,
    /** Silver is the currency and cannot be traded for itself. */
    tradableResources: ["grain", "wood", "stone", "ore", "flour", "bread", "iron", "weapons"] satisfies readonly ResourceId[],
  },
  council: {
    voteDurationMs: 4 * HOUR_MS,
    /** Long enough in real time (15 minutes) for the besieged to gather and vote on peace. */
    siegeVoteDurationMs: 1 * HOUR_MS,
    /** Share of the city's houses that must vote for a result to count. */
    quorumShare: 0.2,
    maxOpenProposalsPerHouse: 3,
    minTaxRate: 0,
    maxTaxRate: 0.5,
    /** Shared constructions (buildings and fortifications) the city can run at once. */
    constructionSlots: 1,
  },
  sharedBuildings: {
    town_hall: { cost: { wood: 300, stone: 300 }, buildTimeMs: 2 * HOUR_MS },
    granary: { cost: { wood: 250, stone: 150 }, buildTimeMs: 90 * MINUTE_MS },
    market: { cost: { wood: 200, stone: 100 }, buildTimeMs: 1 * HOUR_MS },
    barracks: { cost: { wood: 250, stone: 200, iron: 30 }, buildTimeMs: 2 * HOUR_MS },
  } satisfies Record<SharedBuildingType, SharedBuildingDefinition>,
  fortifications: {
    /** Every city starts without walls or gates (M8): it raises them itself, a palisade first. */
    startLevel: 0,
    maxLevel: 5,
    /** Level 1 is a wooden palisade, built together with four wooden gates. */
    palisade: { cost: { wood: 300 }, buildTimeMs: 1 * HOUR_MS } satisfies SharedBuildingDefinition,
    /** From level 2 on the walls and gates are stone: level 2 costs this, each level above `levels.costGrowth` times more. */
    walls: { cost: { stone: 400, wood: 100 }, buildTimeMs: 3 * HOUR_MS } satisfies SharedBuildingDefinition,
    gate: { cost: { wood: 200, stone: 150, iron: 20 }, buildTimeMs: 2 * HOUR_MS } satisfies SharedBuildingDefinition,
  },
  influence: {
    /** Influence points per unit of each resource a house's buildings cost, so property is valued as it was paid. */
    values: {
      grain: 1,
      wood: 1,
      stone: 1,
      ore: 2,
      flour: 2,
      bread: 3,
      iron: 4,
      weapons: 8,
      silver: 1,
    } satisfies Record<ResourceId, number>,
    /** Influence points of an owned plot. */
    plotValue: { city: 60, rural: 30 } satisfies Record<PlotKind, number>,
    /** Share of the influence of the houses that vote that must vote for a result to count. */
    quorumShare: 0.2,
  },
  npc: {
    /** NPC houses every city starts with, one per district. */
    housesPerCity: 4,
    /** What each NPC house owns: its buildings at these levels, on the city plots of its district nearest the square. */
    estate: [
      { type: "home", level: 2 },
      { type: "mill", level: 2 },
      { type: "bakery", level: 2 },
      { type: "warehouse", level: 2 },
      { type: "smelter", level: 1 },
      { type: "armory", level: 1 },
    ] satisfies readonly { type: BuildingType; level: number }[],
    names: ["Rod Kupců", "Rod Sládků", "Rod Zlatníků", "Rod Soukeníků"],
    /**
     * NPC houses grow like players do: every this long since the city was founded, each of their buildings gains a
     * level (up to the maximum), so they stay worth fighting over all season.
     */
    growthMs: 12 * DAY_MS,
  },
  shares: {
    /** Shares of every NPC house. */
    perHouse: 100,
    /** Silver per influence point of a share's base price: a share is worth 1/100 of the house's value. */
    silverPerPoint: 2,
    /** Each share sold makes the next one dearer by this share of the base price (the last costs twice the first). */
    priceGrowth: 1,
    /** Shares one house must hold to take the NPC house over. */
    takeover: 51,
    /**
     * Shares of one NPC house a house can buy per game day: a takeover takes days, in plain sight, so the others
     * can answer it by buying too.
     */
    maxPerDay: 10,
    /** Silver per game hour an NPC house pays out per influence point of its value, split by shares. */
    dividendPerPointHour: 0.004,
    /** Fee on every trade of shares, paid to the treasury: by market level, index 0 for level 1. */
    marketFee: [0.1, 0.08, 0.06, 0.04, 0.02],
  },
  lord: {
    /** Share of the whole city's influence (NPC houses included) above which a house may declare itself lord. */
    threshold: 0.5,
    /** A lord pays this much more for NPC shares: the houses distrust a ruler. */
    sharePremium: 0.5,
    /** A lord's city spends this many times the usual upkeep: keeping order costs. */
    upkeepFactor: 2,
    /**
     * The opposition deposes the lord when its yes votes reach a share of the whole city's influence: `start` when
     * the lord takes power, falling by `perDay` for every game day of rule (unrest grows) down to `min`. A fresh
     * lord is safe, one who rules on a thin majority falls within days, a dominant one lasts.
     */
    conspiracy: { start: 0.5, perDay: 0.02, min: 0.2 },
    /** A deposed lord cannot declare itself again for this long. */
    cooldownMs: 2 * DAY_MS,
  },
  townHall: {
    /** Each level of the town hall shortens votes by this share, down to `minVoteShare` of their length. */
    voteSpeedupPerLevel: 0.1,
    minVoteShare: 0.5,
  },
  loans: {
    /** Terms a borrower can ask for, in whole game days. */
    minTermDays: 1,
    maxTermDays: 14,
    /** Largest sum of one loan, in silver. */
    maxAmount: 100_000,
    /** A borrower promises to pay back at least the sum and at most this many times it. */
    maxRepayFactor: 10,
    /** Loans a house can have as a borrower, asked for or running. */
    maxPerHouse: 5,
  },
  exile: {
    /** An exiled house's men fight this much stronger in battles against the city that drove it out. */
    grudgeBonus: 0.25,
  },
  season: {
    durationMs: 8 * 7 * DAY_MS,
    /** A house's score counts one man sent into battle as this many units of production. */
    battleWeight: 50,
  },
  world: {
    /** Cities a new world starts with, so there is someone to fight from the first day. */
    startingCities: 2,
    /** Sites on the regional map; a world holds at most this many cities. */
    sites: 25,
    /** Distance between neighbouring sites on the regional map, in leagues. */
    citySpacing: 12,
    /** A city founded by a player cannot be attacked for this long. */
    foundingProtectionMs: 2 * DAY_MS,
    /**
     * A city that has been besieged, won or lost, cannot be besieged again for this long, so it can rebuild
     * (the simulations showed cities conquering each other back and forth every day).
     */
    siegeProtectionMs: 3 * DAY_MS,
    cityNameMinLength: 2,
    cityNameMaxLength: 30,
  },
  war: {
    /** What one man of the retinue costs to recruit. */
    recruitCost: { weapons: 2 } satisfies ResourceAmounts,
    maxRecruitAtOnce: 1000,
    /** Time between a campaign passing and the army setting out; houses pledge men meanwhile. */
    musterDurationMs: 2 * HOUR_MS,
    marchLeaguesPerHour: 4,
    /** Time from the army's arrival to the assault; defenders take their posts meanwhile. */
    siegeDurationMs: 2 * HOUR_MS,
    /** Rounds of the sortie, at most. */
    sortieRounds: 3,
    /** Rounds of the assault (gate and city together), at most; the attackers withdraw after them. */
    maxRounds: 30,
    /** Attackers flee once they are down to this share of the men who arrived. */
    routShare: 0.25,
    /** Once the gate is down, defenders give up when they are down to this share of their men; the city falls. */
    defenderYieldShare: 0.35,
    /** Men killed per round per unit of strength. */
    lethality: 0.12,
    /** Losses of a round vary by this share up or down. */
    variance: 0.2,
    /** Strength added to every man of a city per level of its barracks. */
    barracksBonusPerLevel: 0.1,
    /** Strength added to wall defenders per wall level. */
    wallBonusPerLevel: 0.15,
    /** Share of the attackers' blows that reach men on the wall and at the gate. */
    wallCover: 0.4,
    gateHpPerLevel: 100,
    /** Gate damage per attacker per round. */
    gateDamagePerMan: 1,
    /** Gate damage each gate defender prevents per round. */
    gateBlockPerMan: 2,
    /** Strength of a firefighter in a fight, relative to a soldier. */
    fireCombat: 0.5,
    /** Buildings the attackers set on fire per round once inside. */
    burnPerRound: 2,
    /** Fires each firefighter puts out per round, on average. */
    firesPutOutPerMan: 0.25,
    /** Share of the defeated city's treasury the victors carry off. */
    lootShare: 0.3,
    /** Share of a vassal's treasury paid to its overlord once a day. */
    tributeShare: 0.1,
    tributeIntervalMs: DAY_MS,
    /** Treasury goods per resource that each granary level keeps safe from loot and tribute. */
    granaryProtectionPerLevel: 200,
    /**
     * A settlement of fewer houses than this stays out of the war (M8): it can neither be attacked nor lead a
     * campaign. In the simulations a lone exile's camp was otherwise conquered every three days by every city
     * around, a free vassal for all of them; the same holds for anyone who founds a city alone.
     */
    minHouses: 3,
  },
} as const;

export type Balance = typeof BALANCE;
export type TradableResource = (typeof BALANCE.market.tradableResources)[number];
