import { emptyResources, generateCityLayout, regionSites, withResources } from "@hradby/rules";
import type {
  CampaignView,
  CityView,
  CouncilView,
  HouseBuildingView,
  HouseView,
  InfluenceView,
  LoansView,
  MarketView,
  MeView,
  RegionView,
  SeasonView,
  SiegeView,
  TreasuryView,
  WarView,
} from "@hradby/shared";

export const HOUSE_ID = "11111111-1111-4111-8111-111111111111";
export const HOME_PLOT = "22222222-2222-4222-8222-222222222221";
export const FREE_PLOT = "22222222-2222-4222-8222-222222222222";
export const RURAL_PLOT = "22222222-2222-4222-8222-222222222223";

export function meView(withHouse = true): MeView {
  return {
    user: { id: "user", username: "karel" },
    house: withHouse ? { id: HOUSE_ID, name: "Rod Vydrů", cityId: "city" } : null,
  };
}

export function cityView(overrides: Partial<CityView> = {}): CityView {
  return {
    id: "city",
    name: "Vranov",
    state: "peace",
    overlord: null,
    layout: generateCityLayout(),
    plots: [
      { id: HOME_PLOT, x: 5, y: 5, kind: "city", district: 0, ownerHouseId: HOUSE_ID },
      { id: FREE_PLOT, x: 6, y: 5, kind: "city", district: 0, ownerHouseId: HOUSE_ID },
      { id: RURAL_PLOT, x: 1, y: 1, kind: "rural", district: 0, ownerHouseId: HOUSE_ID },
    ],
    buildings: [
      { id: "home", plotId: HOME_PLOT, ownerHouseId: HOUSE_ID, type: "home", level: 1, status: "active", completesAt: null },
    ],
    houses: [
      { id: HOUSE_ID, name: "Rod Vydrů", district: 0 },
      { id: "other", name: "Rod Sousedů", district: 1 },
    ],
    npcs: [],
    fortifications: { walls: 1, gates: { north: 1, east: 2, south: 1, west: 1 }, work: null },
    camp: null,
    ...overrides,
  };
}

export function houseView(overrides: Partial<HouseView> = {}): HouseView {
  return {
    id: HOUSE_ID,
    name: "Rod Vydrů",
    cityId: "city",
    district: 0,
    asOf: Date.now(),
    resources: withResources({ wood: 250, stone: 120, bread: 60, silver: 100 }),
    rates: withResources({ bread: -6 }),
    nextChangeAt: null,
    capacity: 500,
    residents: 12,
    workers: 8,
    retinue: 4,
    away: 0,
    defense: { post: "wall", sortie: false },
    fed: 1,
    taxRate: 0.15,
    tax: emptyResources(),
    buildings: cityView().buildings as HouseBuildingView[],
    flows: [{ buildingId: "home", staffing: 1, efficiency: 1 }],
    ...overrides,
  };
}

export function treasuryView(): TreasuryView {
  return {
    cityId: "city",
    asOf: Date.now(),
    taxRate: 0.15,
    resources: withResources({ wood: 12 }),
    rates: withResources({ wood: 3.75 }),
  };
}

export function marketView(overrides: Partial<MarketView> = {}): MarketView {
  return {
    cityId: "city",
    books: [{ resource: "grain", bids: [], asks: [{ price: 2, quantity: 40, orders: 1 }], lastPrice: 3 }],
    myOrders: [],
    recentTrades: [],
    ...overrides,
  };
}

export const PROPOSAL_ID = "33333333-3333-4333-8333-333333333333";
export const NPC_ID = "44444444-4444-4444-8444-444444444444";

export function influenceView(overrides: Partial<InfluenceView> = {}): InfluenceView {
  return {
    cityId: "city",
    total: 10_000,
    voting: 600,
    houses: [
      { id: HOUSE_ID, name: "Rod Vydrů", influence: 400, share: 0.04 },
      { id: "other", name: "Rod Sousedů", influence: 200, share: 0.02 },
    ],
    npcs: [
      {
        id: NPC_ID,
        name: "Rod Kupců",
        district: 0,
        value: 2000,
        held: 10,
        mine: 4,
        buyPrice: 45,
        sellPrice: 37,
        dividendPerShare: 0.08,
        canBuyToday: 6,
      },
    ],
    offers: [{ id: "offer", npcHouseId: NPC_ID, seller: { id: "other", name: "Rod Sousedů" }, count: 3, price: 50 }],
    fee: 0.1,
    lord: null,
    me: { influence: 400, share: 0.04, declare: "not_enough_influence", cooldownUntil: null },
    ...overrides,
  };
}

export function councilView(overrides: Partial<CouncilView> = {}): CouncilView {
  return {
    cityId: "city",
    houseCount: 2,
    voting: 600,
    myInfluence: 300,
    lord: null,
    quorum: 1,
    open: [
      {
        id: PROPOSAL_ID,
        proposer: { id: "other", name: "Rod Sousedů" },
        action: { type: "set_tax", rate: 0.2 },
        status: "open",
        createdAt: Date.now(),
        closesAt: Date.now() + 3_600_000,
        resolvedAt: null,
        yes: 1,
        no: 0,
        myVote: null,
        failure: null,
        cost: null,
      },
    ],
    recent: [],
    ...overrides,
  };
}
export const TARGET_CITY = "44444444-4444-4444-8444-444444444444";
export const CAMPAIGN_ID = "55555555-5555-4555-8555-555555555555";

export function campaignView(overrides: Partial<CampaignView> = {}): CampaignView {
  return {
    id: CAMPAIGN_ID,
    attacker: { id: TARGET_CITY, name: "Lipník" },
    target: { id: "city", name: "Vranov" },
    gate: "north",
    status: "besieging",
    departsAt: Date.now() - 4 * 3_600_000,
    arrivesAt: Date.now() - 600_000,
    assaultAt: Date.now() + 3_000_000,
    returnsAt: null,
    men: 30,
    myMen: 0,
    outcome: null,
    loot: null,
    hasLog: false,
    ...overrides,
  };
}

export function warView(overrides: Partial<WarView> = {}): WarView {
  return {
    cityId: "city",
    outOfWar: false,
    minHouses: 3,
    cities: [{ id: TARGET_CITY, name: "Lipník", houseCount: 3, distance: 12, marchMs: 3 * 3_600_000, overlordCityId: null, outOfWar: false }],
    overlord: null,
    vassals: [],
    outgoing: [],
    incoming: [],
    history: [],
    grudges: [],
    grudgeBonus: 0.25,
    ...overrides,
  };
}

export function loansView(overrides: Partial<LoansView> = {}): LoansView {
  return { cityId: "city", requests: [], mine: [], recent: [], pledgedPlotIds: [], ...overrides };
}

export function siegeView(): SiegeView {
  return {
    campaign: campaignView({ status: "returning", outcome: "victory", hasLog: true }),
    city: cityView(),
    winner: "attackers",
    log: {
      gateMaxHp: 100,
      start: { attackers: 30, defenders: { wall: 4, gate: 0, fire: 0, sortie: 0 } },
      winner: "attackers",
      breached: true,
      rounds: [
        {
          round: 1,
          phase: "gate",
          attackers: 28,
          defenders: { wall: 3, gate: 0, fire: 0, sortie: 0 },
          attackersLost: 2,
          defendersLost: 1,
          gateHp: 0,
          burned: [],
          saved: [],
        },
        {
          round: 2,
          phase: "city",
          attackers: 27,
          defenders: { wall: 0, gate: 0, fire: 0, sortie: 0 },
          attackersLost: 1,
          defendersLost: 3,
          gateHp: 0,
          burned: [HOME_PLOT],
          saved: [],
        },
      ],
    },
  };
}

export function regionView(overrides: Partial<RegionView> = {}): RegionView {
  const sites = regionSites().map((p, site) => ({ site, ...p }));
  return {
    sites,
    cities: [
      { id: "city", name: "Vranov", site: 0, x: 0, y: 0, houseCount: 2, overlordCityId: null, protectedUntil: null, camp: false, walls: 2, outOfWar: false },
      { id: TARGET_CITY, name: "Lipník", site: 1, x: 12, y: 0, houseCount: 3, overlordCityId: null, protectedUntil: null, camp: false, walls: 0, outOfWar: false },
    ],
    armies: [],
    myCityId: "city",
    alliances: [],
    ...overrides,
  };
}

export function seasonView(overrides: Partial<SeasonView> = {}): SeasonView {
  return {
    world: { id: "world", name: "Svět 1", startsAt: Date.now() - 86_400_000, endsAt: Date.now() + 10 * 86_400_000 },
    cities: [
      { id: "city", name: "Vranov", vassals: 1, houseCount: 2, score: 1500, rank: 1 },
      { id: TARGET_CITY, name: "Lipník", vassals: 0, houseCount: 3, score: 900, rank: 2 },
    ],
    houses: [{ id: HOUSE_ID, name: "Rod Vydrů", produced: 1200, battle: 4, score: 1400, rank: 1 }],
    previous: null,
    ...overrides,
  };
}
