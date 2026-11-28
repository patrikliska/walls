import { buildApp } from "./app.ts";
import { systemClock } from "./clock.ts";
import { loadConfig } from "./config.ts";
import { createDb } from "./db/client.ts";
import { EventScheduler } from "./events/queue.ts";
import { gameEventHandlers, GameService } from "./game/service.ts";
import { ensureDevPlayer } from "./game/setup.ts";

const config = loadConfig();
const db = createDb(config.databaseUrl);
const clock = systemClock;

const player = await ensureDevPlayer(db, clock.now());
const scheduler = new EventScheduler(db, clock, gameEventHandlers, (error) => console.error(error));
const service = new GameService(db, clock, (dueAt) => scheduler.notify(dueAt));

const app = await buildApp({ game: { service, player, catchUp: () => scheduler.run() } });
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
