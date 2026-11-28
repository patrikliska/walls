import cookie from "@fastify/cookie";
import websocket from "@fastify/websocket";
import type { HealthResponse } from "@hradby/shared";
import Fastify, { type FastifyInstance } from "fastify";
import { authRoutes } from "./routes/auth.ts";
import type { GameContext } from "./routes/context.ts";
import { gameRoutes } from "./routes/game.ts";

export const VERSION = "0.0.0";

export interface AppOptions {
  game?: GameContext;
  logger?: boolean;
}

export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? process.env.NODE_ENV !== "test" });

  await app.register(cookie);
  await app.register(websocket);

  app.get("/api/health", async (): Promise<HealthResponse> => ({ status: "ok", version: VERSION }));

  if (options.game) {
    await app.register(authRoutes, options.game);
    await app.register(gameRoutes, options.game);
  }

  return app;
}
