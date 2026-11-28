/**
 * Every game constant lives here (architecture rule 5).
 * All values are first guesses; tuning happens in M6 with the simulator.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const BALANCE = {
  city: {
    maxHouses: 50,
    districts: 4,
    gates: 4,
  },
  house: {
    startingPlots: 3,
  },
  treasury: {
    defaultTaxRate: 0.15,
  },
  council: {
    voteDurationMs: 4 * HOUR_MS,
    siegeVoteDurationMs: 15 * MINUTE_MS,
    quorumShare: 0.2,
  },
  season: {
    durationMs: 8 * 7 * DAY_MS,
  },
} as const;

export type Balance = typeof BALANCE;
