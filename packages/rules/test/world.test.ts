import { describe, expect, it } from "vitest";
import {
  BALANCE,
  firstFreeSite,
  houseScore,
  isProtected,
  protectedUntil,
  rankCities,
  rankHouses,
  regionSites,
  settle,
  validateCityName,
  validateSite,
} from "../src/index.ts";
import { HOUR, building, house } from "./helpers.ts";

describe("regional map", () => {
  it("has distinct sites and hands out the lowest free one", () => {
    const sites = regionSites();
    expect(sites).toHaveLength(BALANCE.world.sites);
    expect(new Set(sites.map((s) => `${s.x},${s.y}`)).size).toBe(sites.length);
    expect(firstFreeSite(new Set([0, 1, 3]))).toBe(2);
    expect(firstFreeSite(new Set(sites.map((_, i) => i)))).toBeNull();
  });

  it("validates founding a city", () => {
    expect(validateCityName("Kutná Hora")).toBeNull();
    expect(validateCityName(" X ")).toBe("invalid_city_name");
    expect(validateCityName("x".repeat(BALANCE.world.cityNameMaxLength + 1))).toBe("invalid_city_name");
    expect(validateSite(4, new Set([0, 1]))).toBeNull();
    expect(validateSite(1, new Set([0, 1]))).toBe("site_taken");
    expect(validateSite(BALANCE.world.sites, new Set())).toBe("site_taken");
  });

  it("protects a founded city for a while, starting cities never", () => {
    expect(isProtected(1000, 1000 + BALANCE.world.foundingProtectionMs - 1)).toBe(true);
    expect(isProtected(1000, 1000 + BALANCE.world.foundingProtectionMs)).toBe(false);
    expect(isProtected(null, 0)).toBe(false);
  });

  it("protects a city for a while after every siege, whatever its outcome", () => {
    const siege = 10 * BALANCE.time.DAY_MS;
    expect(isProtected(null, siege + BALANCE.world.siegeProtectionMs - 1, siege)).toBe(true);
    expect(isProtected(null, siege + BALANCE.world.siegeProtectionMs, siege)).toBe(false);
    // The later of the two protections counts.
    expect(protectedUntil(0, siege)).toBe(siege + BALANCE.world.siegeProtectionMs);
    expect(protectedUntil(siege, 0)).toBe(siege + BALANCE.world.foundingProtectionMs);
    expect(protectedUntil(null, null)).toBeNull();
  });
});

describe("season ranking", () => {
  it("counts production during settling, tax included", () => {
    const h = house([building("home"), building("field")], {}, 4, 0.2);
    const after = settle(h, 2 * HOUR);
    expect(after.produced).toBeCloseTo(2 * BALANCE.buildings.field.outputs.grain);
  });

  it("ranks houses by production and men in battle", () => {
    const ranked = rankHouses([
      { id: "a", name: "Áčko", produced: 1000, battle: 0 },
      { id: "b", name: "Béčko", produced: 100, battle: 20 },
    ]);
    expect(houseScore({ produced: 100, battle: 20 })).toBe(100 + 20 * BALANCE.season.battleWeight);
    expect(ranked.map((h) => [h.id, h.rank])).toEqual([
      ["b", 1],
      ["a", 2],
    ]);
  });

  it("puts the city with the most vassals first, then the higher score, then the older site", () => {
    const h = (produced: number) => [{ id: `h${produced}`, name: "h", produced, battle: 0 }];
    const ranked = rankCities([
      { id: "rich", name: "Bohatá", site: 0, vassals: 1, houses: h(10_000) },
      { id: "lord", name: "Panská", site: 3, vassals: 2, houses: h(10) },
      { id: "twin", name: "Dvojče", site: 2, vassals: 1, houses: h(10_000) },
    ]);
    expect(ranked.map((c) => c.id)).toEqual(["lord", "rich", "twin"]);
    expect(ranked[0]).toMatchObject({ rank: 1, vassals: 2, houseCount: 1, score: 10 });
  });

  it("breaks a tie by the houses' average score, so a big city does not win by size alone", () => {
    const houses = (n: number, produced: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `h${n}-${i}`, name: "h", produced, battle: 0 }));
    const ranked = rankCities([
      { id: "big", name: "Velká", site: 0, vassals: 0, houses: houses(12, 1000) },
      { id: "small", name: "Malá", site: 1, vassals: 0, houses: houses(4, 1500) },
    ]);
    expect(ranked.map((c) => c.id)).toEqual(["small", "big"]);
    expect(ranked[1]).toMatchObject({ houseCount: 12, score: 1000 });
  });
});
