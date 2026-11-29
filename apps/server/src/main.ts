import { buildApp } from "./app.ts";
import { Accounts } from "./auth/accounts.ts";
import { systemClock } from "./clock.ts";
import { loadConfig } from "./config.ts";
import { createDb } from "./db/client.ts";
import { EventScheduler } from "./events/queue.ts";
import { CouncilService, councilEventHandlers } from "./game/council.ts";
import { DebtService, debtEventHandlers } from "./game/debts.ts";
import { exileEventHandlers } from "./game/exile.ts";
import { gameEventHandlers, GameService } from "./game/service.ts";
import { ensureCurrentWorld } from "./game/setup.ts";
import { InfluenceService } from "./game/influence.ts";
import { upkeepEventHandlers } from "./game/upkeep.ts";
import { WarService, warEventHandlers } from "./game/war.ts";
import { WorldService, seasonEventHandlers } from "./game/world.ts";
import { LiveHub } from "./live/hub.ts";

const config = loadConfig();
const db = createDb(config.databaseUrl);
const clock = systemClock;
const hub = new LiveHub();

await ensureCurrentWorld(db, clock.now());
const notifyScheduler = (dueAt: number) => scheduler.notify(dueAt);
const scheduler: EventScheduler = new EventScheduler(
  db,
  clock,
  {
    ...gameEventHandlers,
    ...councilEventHandlers(notifyScheduler),
    ...warEventHandlers(notifyScheduler),
    ...seasonEventHandlers(notifyScheduler),
    ...upkeepEventHandlers(notifyScheduler),
    ...debtEventHandlers(),
    ...exileEventHandlers(notifyScheduler),
  },
  (error) => console.error(error),
  (change) => hub.publish(change),
);
const service = new GameService(
  db,
  clock,
  (change) => hub.publish(change),
  (dueAt) => scheduler.notify(dueAt),
);
const council = new CouncilService(db, clock, (change) => hub.publish(change), notifyScheduler);
const war = new WarService(db, clock, service, (change) => hub.publish(change));
const world = new WorldService(db, clock);
const influence = new InfluenceService(db, clock, (change) => hub.publish(change));
const debts = new DebtService(db, clock, (change) => hub.publish(change), notifyScheduler);
const accounts = new Accounts(db);

const app = await buildApp({
  game: {
    db,
    clock,
    service,
    council,
    war,
    world,
    influence,
    debts,
    accounts,
    hub,
    catchUp: () => scheduler.run(),
    secureCookies: process.env.NODE_ENV === "production",
  },
});
await scheduler.start();

const shutdown = async () => {
  scheduler.stop();
  await app.close();
  await db.$client.end();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

try {
  await app.listen({ port: config.port, host: "0.0.0.0" });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
