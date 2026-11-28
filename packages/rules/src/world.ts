import { BALANCE } from "./balance.ts";
import { cityMapPosition, type MapPoint } from "./war.ts";

// ---- The regional map

/** Every site of the regional map, in the order new cities take them (closest to the first city first). */
export function regionSites(): MapPoint[] {
  return Array.from({ length: BALANCE.world.sites }, (_, i) => cityMapPosition(i));
}

export function sitePosition(site: number): MapPoint {
  return cityMapPosition(site);
}

/** The lowest site no city stands on, or null when the region is full. */
export function firstFreeSite(taken: ReadonlySet<number>): number | null {
  for (let i = 0; i < BALANCE.world.sites; i++) if (!taken.has(i)) return i;
  return null;
}

export type FoundingError = "invalid_city_name" | "site_taken";

export function validateCityName(name: string): FoundingError | null {
  const trimmed = name.trim();
  const { cityNameMinLength, cityNameMaxLength } = BALANCE.world;
  return trimmed.length >= cityNameMinLength && trimmed.length <= cityNameMaxLength ? null : "invalid_city_name";
}

export function validateSite(site: number, taken: ReadonlySet<number>): FoundingError | null {
  return Number.isInteger(site) && site >= 0 && site < BALANCE.world.sites && !taken.has(site) ? null : "site_taken";
}

/** When a city founded at `foundedAt` (by a player, or with its world) can first be attacked; null when never protected. */
export function protectedUntil(foundedAt: number | null): number | null {
  return foundedAt === null ? null : foundedAt + BALANCE.world.foundingProtectionMs;
}

export function isProtected(foundedAt: number | null, now: number): boolean {
  const until = protectedUntil(foundedAt);
  return until !== null && now < until;
}

// ---- The season ranking

export interface HouseContribution {
  id: string;
  name: string;
  /** Units produced this season, tax included. */
  produced: number;
  /** Men the house put into battles this season, attacking or defending. */
  battle: number;
}

export interface RankedHouse extends HouseContribution {
  score: number;
  rank: number;
}

export interface CityStanding {
  id: string;
  name: string;
  /** Site on the regional map; the earlier founded city wins a full tie. */
  site: number;
  vassals: number;
  houses: readonly HouseContribution[];
}

export interface RankedCity {
  id: string;
  name: string;
  vassals: number;
  houseCount: number;
  /** Sum of its houses' scores; breaks ties between cities with as many vassals. */
  score: number;
  rank: number;
}

/** A house's contribution in one number: production plus men in battle, weighted. */
export function houseScore(h: Pick<HouseContribution, "produced" | "battle">): number {
  return Math.round(h.produced + h.battle * BALANCE.season.battleWeight);
}

/** Houses of a city, best contribution first. */
export function rankHouses(houses: readonly HouseContribution[]): RankedHouse[] {
  return houses
    .map((h) => ({ ...h, score: houseScore(h) }))
    .toSorted((a, b) => b.score - a.score || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map((h, i) => ({ ...h, rank: i + 1 }));
}

/** The season's winner is the city with the most vassals; ties go to the higher score, then the older site. */
export function rankCities(cities: readonly CityStanding[]): RankedCity[] {
  return cities
    .map((c) => ({
      id: c.id,
      name: c.name,
      site: c.site,
      vassals: c.vassals,
      houseCount: c.houses.length,
      score: c.houses.reduce((total, h) => total + houseScore(h), 0),
    }))
    .toSorted((a, b) => b.vassals - a.vassals || b.score - a.score || a.site - b.site)
    .map(({ site: _site, ...c }, i) => ({ ...c, rank: i + 1 }));
}
