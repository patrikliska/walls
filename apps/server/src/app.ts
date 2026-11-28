import websocket from "@fastify/websocket";
import type { HealthResponse } from "@hradby/shared";
import Fastify, { type FastifyInstance } from "fastify";
import { gameRoutes, type GameRoutesOptions } from "./routes/game.ts";

export const VERSION = "0.0.0";

export interface AppOptions {
  game?: GameRoutesOptions;
  logger?: boolean;
}

export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? process.env.NODE_ENV !== "test" });

  await app.register(websocket);

  app.get("/api/health", async (): Promise<HealthResponse> => ({ status: "ok", version: VERSION }));

  app.get("/ws", { websocket: true }, (socket) => {
    socket.send(JSON.stringify({ type: "hello", version: VERSION }));
  });

  if (options.game) {
    await app.register(gameRoutes, options.game);
  }

  return app;
}
