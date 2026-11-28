import { buildApp } from "../src/app.ts";
import type { Clock } from "../src/clock.ts";
import { createDb, type Db } from "../src/db/client.ts";
import { processDueEvents } from "../src/events/queue.ts";
import { gameEventHandlers, GameService } from "../src/game/service.ts";
import { createCity, createHouse, createWorld } from "../src/game/setup.ts";
import { testDatabaseUrl } from "./db-url.ts";

export class TestClock implements Clock {
  constructor(public time: number) {}
  now() {
    return this.time;
  }
  advance(ms: number) {
    this.time += ms;
  }
}

/** Each test gets its own world, so tests never see each other's rows (every row has a world_id). */
export async function createTestGame(start = Date.UTC(2026, 0, 1)) {
  const db: Db = createDb(testDatabaseUrl());
  const clock = new TestClock(start);
  const worldId = await createWorld(db, "Test", clock.now());
  const cityId = await createCity(db, worldId, "Testov");
  const houseId = await createHouse(db, cityId, "Rod Testů", clock.now());

  const service = new GameService(db, clock);
  // The test clock does not move on its own, so catch up on each request instead of arming timers.
  const catchUp = async () => {
    await processDueEvents(db, clock, gameEventHandlers);
  };
  const app = await buildApp({ logger: false, game: { service, player: { houseId, cityId }, catchUp } });

  return {
    db,
    clock,
    worldId,
    cityId,
    houseId,
    service,
    app,
    async close() {
      await app.close();
      await db.$client.end();
    },
  };
}

export type TestGame = Awaited<ReturnType<typeof createTestGame>>;
