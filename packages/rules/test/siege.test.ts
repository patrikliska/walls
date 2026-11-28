import { describe, expect, it } from "vitest";
import { generateCityLayout, simulateSiege, siegeTargets, type SiegeInput } from "../src/index.ts";

function input(overrides: Partial<SiegeInput> = {}): SiegeInput {
  return {
    seed: 1,
    attackers: [
      { houseId: "a1", men: 30 },
      { houseId: "a2", men: 10 },
    ],
    defenders: [
      { houseId: "d1", men: 6, post: "wall", sortie: false },
      { houseId: "d2", men: 4, post: "gate", sortie: false },
    ],
    attackerBarracks: 0,
    defenderBarracks: 0,
    wallsLevel: 1,
    gateLevel: 1,
    rural: [{ buildingId: "field", plotId: "p-field", level: 1 }],
    city: [
      { buildingId: "mill", plotId: "p-mill", level: 2 },
      { buildingId: "home", plotId: "p-home", level: 1 },
    ],
    ...overrides,
  };
}

const total = (losses: Record<string, number>) => Object.values(losses).reduce((a, b) => a + b, 0);

describe("simulateSiege", () => {
  it("is deterministic for the same seed", () => {
    expect(simulateSiege(input())).toEqual(simulateSiege(input()));
    const other = simulateSiege(input({ seed: 99 }));
    expect(other.log.rounds.length).toBeGreaterThan(0);
  });

  it("keeps the books: losses match the log and nobody dies twice", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const result = simulateSiege(input({ seed }));
      const { log } = result;
      const last = log.rounds.at(-1);
      if (!last) throw new Error("empty log");
      expect(log.start.attackers - last.attackers).toBe(total(result.attackerLosses));
      const remaining = last.defenders.wall + last.defenders.gate + last.defenders.fire;
      expect(10 - remaining).toBe(total(result.defenderLosses));
      expect(result.attackerLosses.a1 ?? 0).toBeLessThanOrEqual(30);
      expect(result.defenderLosses.d2 ?? 0).toBeLessThanOrEqual(4);
      expect(log.rounds.map((r) => r.round)).toEqual(log.rounds.map((_, i) => i + 1));
      expect(log.winner).toBe(result.winner);
    }
  });

  it("follows the order: rural plots first, then the gate, then the buildings closest to it", () => {
    const result = simulateSiege(input({ defenders: [] }));
    const phases = result.log.rounds.map((r) => r.phase);
    expect(phases[0]).toBe("ravage");
    expect(result.log.rounds[0]?.burned).toEqual(["p-field"]);
    expect(phases.slice(1).every((p) => p === "gate")).toBe(true);
    // Nobody defends, so the city falls as soon as the gate does, before anything inside burns.
    expect(result.winner).toBe("attackers");
    expect(result.log.breached).toBe(true);
    expect(result.damage).toEqual([{ buildingId: "field", plotId: "p-field", level: 0 }]);
  });

  it("burns buildings inside in order and firefighters save some", () => {
    const city = Array.from({ length: 20 }, (_, i) => ({ buildingId: `b${i}`, plotId: `p${i}`, level: 2 }));
    const weak = input({ attackers: [{ houseId: "a1", men: 200 }], defenders: [{ houseId: "d1", men: 40, post: "fire", sortie: false }], city });
    const result = simulateSiege(weak);
    const inside = result.log.rounds.filter((r) => r.phase === "city");
    expect(inside.length).toBeGreaterThan(0);
    const touched = inside.flatMap((r) => [...r.saved, ...r.burned]);
    // Every round takes the next buildings from the front of the list.
    expect(touched).toEqual(city.slice(0, touched.length).map((b) => b.plotId));
    expect(inside.some((r) => r.saved.length > 0)).toBe(true);
    for (const d of result.damage.filter((x) => x.buildingId.startsWith("b"))) expect(d.level).toBe(1);
  });

  it("strong walls and many defenders hold the gate", () => {
    const result = simulateSiege(
      input({
        attackers: [{ houseId: "a1", men: 20 }],
        defenders: [
          { houseId: "d1", men: 40, post: "wall", sortie: false },
          { houseId: "d2", men: 20, post: "gate", sortie: false },
        ],
        wallsLevel: 5,
        gateLevel: 5,
      }),
    );
    expect(result.winner).toBe("defenders");
    expect(result.log.breached).toBe(false);
    expect(result.damage.every((d) => d.plotId === "p-field")).toBe(true);
  });

  it("a strong sortie routs the army before it reaches the rural plots", () => {
    const result = simulateSiege(
      input({
        attackers: [{ houseId: "a1", men: 8 }],
        defenders: [{ houseId: "d1", men: 80, post: "wall", sortie: true }],
        defenderBarracks: 3,
      }),
    );
    expect(result.log.rounds[0]?.phase).toBe("sortie");
    expect(result.winner).toBe("defenders");
    expect(result.damage).toEqual([]);
  });

  it("barracks make the same army stronger", () => {
    const losses = (barracks: number) => {
      let sumLost = 0;
      const defenders = [{ houseId: "d1", men: 200, post: "wall" as const, sortie: false }];
      for (let seed = 1; seed <= 30; seed++) {
        sumLost += total(simulateSiege(input({ seed, defenders, attackerBarracks: barracks })).defenderLosses);
      }
      return sumLost;
    };
    expect(losses(5)).toBeGreaterThan(losses(0));
  });
});

describe("a fallen city", () => {
  it("is not wiped out: its defenders give up while some are left", () => {
    const defenders = [{ houseId: "d1", men: 40, post: "fire" as const, sortie: false }];
    for (let seed = 1; seed <= 20; seed++) {
      const result = simulateSiege(input({ seed, attackers: [{ houseId: "a1", men: 300 }], defenders }));
      expect(result.winner).toBe("attackers");
      expect(result.log.rounds.at(-1)?.defenders.fire).toBeGreaterThan(0);
      expect(result.defenderLosses.d1 ?? 0).toBeLessThan(40);
    }
  });
});

describe("siegeTargets", () => {
  it("orders rural buildings at the gate and city buildings by distance to it", () => {
    const layout = generateCityLayout();
    const north = layout.gates.find((g) => g.side === "north")?.rect;
    if (!north) throw new Error("no north gate");
    const near = layout.plots.find((p) => p.kind === "city" && p.y === layout.inner.y && Math.abs(p.x - north.x) <= 2);
    const far = layout.plots.find((p) => p.kind === "city" && p.y === layout.inner.y + layout.inner.h - 1);
    const ruralNorth = layout.plots.find((p) => p.kind === "rural" && p.gate === "north");
    const ruralSouth = layout.plots.find((p) => p.kind === "rural" && p.gate === "south");
    if (!near || !far || !ruralNorth || !ruralSouth) throw new Error("plots missing");
    const on = (id: string, p: (typeof layout.plots)[number]) => ({ buildingId: id, plotId: id, level: 1, ...p });

    const targets = siegeTargets(layout, "north", [on("far", far), on("near", near), on("rn", ruralNorth), on("rs", ruralSouth)]);
    expect(targets.rural.map((t) => t.buildingId)).toEqual(["rn"]);
    expect(targets.city.map((t) => t.buildingId)).toEqual(["near", "far"]);
  });
});
