import { BALANCE, withResources } from "@hradby/rules";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cities, scheduledEvents } from "../src/db/schema.ts";
import { TREASURY_UPKEEP, startSeason } from "../src/game/setup.ts";
import { createTestGame, type TestGame } from "./fixtures.ts";

const DAY = BALANCE.time.DAY_MS;
const share = BALANCE.treasury.upkeepShare;

let game: TestGame;

beforeEach(async () => {
  game = await createTestGame();
});

afterEach(async () => {
  await game.close();
});

const wood = async () => {
  const [city] = await game.db.select({ treasury: cities.treasury }).from(cities).where(eq(cities.id, game.cityId));
  return withResources(city?.treasury ?? {}).wood;
};

describe("treasury upkeep", () => {
  it("takes its share once a day, from the start of the season to its end", async () => {
    await startSeason(game.db, game.worldId, game.clock.now());
    // Scheduling it twice changes nothing.
    await startSeason(game.db, game.worldId, game.clock.now());
    await game.db.update(cities).set({ treasury: withResources({ wood: 1000 }) }).where(eq(cities.id, game.cityId));

    game.clock.advance(DAY - 1);
    await game.catchUp();
    expect(await wood()).toBe(1000);

    game.clock.advance(1);
    await game.catchUp();
    const afterOne = 1000 - Math.floor(1000 * share);
    expect(await wood()).toBe(afterOne);

    game.clock.advance(DAY);
    await game.catchUp();
    expect(await wood()).toBe(afterOne - Math.floor(afterOne * share));

    const pending = await game.db
      .select()
      .from(scheduledEvents)
      .where(eq(scheduledEvents.worldId, game.worldId));
    expect(pending.filter((e) => e.type === TREASURY_UPKEEP && e.status === "pending")).toHaveLength(1);
  });
});
