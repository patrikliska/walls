import { describe, expect, it } from "vitest";
import {
  BALANCE,
  afterUpkeep,
  availableWorkers,
  cityMapPosition,
  dismiss,
  mapDistance,
  marchDuration,
  nextTributeAt,
  recruit,
  seededRandom,
  seize,
  splitLoot,
  splitProportionally,
  withResources,
} from "../src/index.ts";
import { HOUR, building, house } from "./helpers.ts";

describe("retinue", () => {
  it("recruits free residents for weapons", () => {
    const h = house([building("home")], { weapons: 10 }, 4);
    const result = recruit(h, 3, 0);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.retinue).toBe(7);
    expect(result.value.resources.weapons).toBe(10 - 3 * (BALANCE.war.recruitCost.weapons ?? 0));
    expect(availableWorkers(result.value)).toBe(BALANCE.buildings.home.residents - 7);
  });

  it("refuses without weapons or free residents", () => {
    expect(recruit(house([building("home")], {}, 4), 1, 0)).toEqual({ ok: false, error: "not_enough_resources" });
    const full = house([building("home")], { weapons: 100 }, BALANCE.buildings.home.residents);
    expect(recruit(full, 1, 0)).toEqual({ ok: false, error: "not_enough_residents" });
    // Men away on a campaign do not work either.
    expect(recruit({ ...house([building("home")], { weapons: 100 }, 4), away: 8 }, 1, 0)).toEqual({
      ok: false,
      error: "not_enough_residents",
    });
  });

  it("dismisses men back to work", () => {
    const result = dismiss(house([building("home")], {}, 4), 3, HOUR);
    expect(result.ok && result.value.retinue).toBe(1);
    expect(dismiss(house([building("home")], {}, 4), 5, 0)).toEqual({ ok: false, error: "not_enough_men" });
  });
});

describe("world map", () => {
  it("spirals cities around the first one and marches for hours", () => {
    expect(cityMapPosition(0)).toEqual({ x: 0, y: 0 });
    const s = BALANCE.world.citySpacing;
    expect(cityMapPosition(1)).toEqual({ x: s, y: 0 });
    expect(cityMapPosition(2)).toEqual({ x: s, y: s });
    expect(cityMapPosition(3)).toEqual({ x: 0, y: s });
    const positions = Array.from({ length: 30 }, (_, i) => `${cityMapPosition(i).x},${cityMapPosition(i).y}`);
    expect(new Set(positions).size).toBe(30);
    const march = marchDuration(mapDistance(cityMapPosition(0), cityMapPosition(1)));
    expect(march).toBe(Math.round((s / BALANCE.war.marchLeaguesPerHour) * HOUR));
    expect(march).toBeGreaterThanOrEqual(HOUR);
  });
});

describe("loot and tribute", () => {
  it("takes a share above what the granaries protect", () => {
    const { taken, left } = seize(withResources({ wood: 1000, stone: 100 }), 0.5, 1);
    const kept = BALANCE.war.granaryProtectionPerLevel;
    expect(taken.wood).toBe(Math.floor((1000 - kept) * 0.5));
    expect(taken.stone).toBe(0);
    expect(left.wood + taken.wood).toBe(1000);
  });

  it("splits whole units by contribution without losing any", () => {
    expect(splitProportionally(10, [1, 1, 1])).toEqual([4, 3, 3]);
    expect(splitProportionally(7, [0, 5])).toEqual([0, 7]);
    expect(splitProportionally(5, [0, 0])).toEqual([0, 0]);
    const shares = splitLoot(withResources({ grain: 100 }), [
      { houseId: "a", men: 30 },
      { houseId: "b", men: 10 },
    ]);
    expect(shares.get("a")?.grain).toBe(75);
    expect(shares.get("b")?.grain).toBe(25);
  });

  it("schedules tribute once a day from the start of vassalage", () => {
    const day = BALANCE.war.tributeIntervalMs;
    expect(nextTributeAt(1000, 1000)).toBe(1000 + day);
    expect(nextTributeAt(1000, 1000 + day)).toBe(1000 + 2 * day);
    expect(nextTributeAt(1000, 1000 + 2.5 * day)).toBe(1000 + 3 * day);
  });
});

describe("seeded randomness", () => {
  it("repeats for the same seed and differs for another", () => {
    const a = seededRandom(7);
    const b = seededRandom(7);
    const c = seededRandom(8);
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
    expect(c()).not.toBe(first[0]);
    for (const value of first) expect(value).toBeGreaterThanOrEqual(0);
  });
});

describe("treasury upkeep", () => {
  it("spends a share of what the granaries do not keep safe", () => {
    const treasury = withResources({ wood: 1000, stone: 100 });
    const left = afterUpkeep(treasury, 0);
    expect(left.wood).toBe(1000 - Math.floor(1000 * BALANCE.treasury.upkeepShare));
    const guarded = afterUpkeep(treasury, 1);
    // A granary level keeps the stone safe entirely and part of the wood.
    expect(guarded.stone).toBe(100);
    expect(guarded.wood).toBeGreaterThan(left.wood);
  });
});
