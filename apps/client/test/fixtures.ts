import { emptyResources, generateCityLayout, withResources } from "@hradby/rules";
import type { CityView, CouncilView, HouseBuildingView, HouseView, MarketView, MeView, TreasuryView } from "@hradby/shared";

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

export function cityView(): CityView {
  return {
    id: "city",
    name: "Vranov",
    state: "peace",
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
    fortifications: { walls: 1, gates: { north: 1, east: 2, south: 1, west: 1 }, work: null },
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

export function councilView(overrides: Partial<CouncilView> = {}): CouncilView {
  return {
    cityId: "city",
    houseCount: 2,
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