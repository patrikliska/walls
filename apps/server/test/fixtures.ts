import type { MeView } from "@hradby/shared";
import type { InjectOptions, LightMyRequestResponse } from "fastify";
import { expect } from "vitest";
import { buildApp } from "../src/app.ts";
import { Accounts } from "../src/auth/accounts.ts";
import type { Clock } from "../src/clock.ts";
import { createDb, type Db } from "../src/db/client.ts";
import { processDueEvents } from "../src/events/queue.ts";
import { CouncilService, councilEventHandlers } from "../src/game/council.ts";
import { DebtService, debtEventHandlers } from "../src/game/debts.ts";
import { exileEventHandlers } from "../src/game/exile.ts";
import { gameEventHandlers, GameService } from "../src/game/service.ts";
import { createCity, createWorld } from "../src/game/setup.ts";
import { InfluenceService } from "../src/game/influence.ts";
import { upkeepEventHandlers } from "../src/game/upkeep.ts";
import { WarService, warEventHandlers } from "../src/game/war.ts";
import { WorldService, seasonEventHandlers } from "../src/game/world.ts";
import { LiveHub, type Change } from "../src/live/hub.ts";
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

let counter = 0;

/** Each test gets its own world, so tests never see each other's rows (every row has a world_id). */
export async function createTestGame(start = Date.UTC(2026, 0, 1)) {
  const db: Db = createDb(testDatabaseUrl());
  const clock = new TestClock(start);
  const worldId = await createWorld(db, "Test", clock.now());
  const cityId = await createCity(db, worldId, "Testov");

  const hub = new LiveHub();
  const published: Change[] = [];
  const publish = (change: Change) => {
    published.push(change);
    hub.publish(change);
  };
  const service = new GameService(db, clock, publish);
  const council = new CouncilService(db, clock, publish);
  const war = new WarService(db, clock, service, publish);
  const world = new WorldService(db, clock);
  const influence = new InfluenceService(db, clock, publish);
  const debts = new DebtService(db, clock, publish);
  const handlers = {
    ...gameEventHandlers,
    ...councilEventHandlers(),
    ...warEventHandlers(),
    ...seasonEventHandlers(),
    ...upkeepEventHandlers(),
    ...debtEventHandlers(),
    ...exileEventHandlers(),
  };
  // The test clock does not move on its own, so catch up on each request instead of arming timers.
  const catchUp = async () => {
    await processDueEvents(db, clock, handlers, publish);
  };
  const app = await buildApp({
    logger: false,
    game: { db, clock, service, council, war, world, influence, debts, accounts: new Accounts(db), hub, catchUp, secureCookies: false },
  });

  /** Registers a fresh user, joins the world (the given city, or the oldest with room) and returns a client. */
  async function player(houseName = `Rod ${++counter}`, cityId?: string) {
    const username = `hrac_${Date.now().toString(36)}_${++counter}`;
    const register = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { username, password: "heslo-123" },
    });
    expect(register.statusCode).toBe(200);
    const cookie = sessionCookie(register);
    const join = await app.inject({
      method: "POST",
      url: "/api/world/join",
      headers: { cookie },
      payload: cityId ? { houseName, cityId } : { houseName },
    });
    expect(join.statusCode).toBe(200);
    const me: MeView = join.json();
    if (!me.house) throw new Error("Join returned no house");

    const request = (method: "GET" | "POST" | "DELETE", url: string, payload?: Record<string, unknown>) => {
      const options: InjectOptions = { method, url, headers: { cookie } };
      if (payload !== undefined) options.payload = payload;
      return app.inject(options);
    };
    return { username, cookie, house: me.house, request };
  }

  return {
    db,
    clock,
    worldId,
    cityId,
    hub,
    published,
    service,
    council,
    war,
    app,
    player,
    /** Processes due events now (the test clock does not move on its own). */
    catchUp,
    async close() {
      await app.close();
      await db.$client.end();
    },
  };
}

export function sessionCookie(response: LightMyRequestResponse): string {
  const cookie = response.cookies.find((c) => c.name === "hradby_session");
  if (!cookie) throw new Error("No session cookie set");
  return `${cookie.name}=${cookie.value}`;
}

export type TestGame = Awaited<ReturnType<typeof createTestGame>>;
export type TestPlayer = Awaited<ReturnType<TestGame["player"]>>;
