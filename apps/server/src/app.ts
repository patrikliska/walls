import websocket from "@fastify/websocket";
import type { HealthResponse } from "@hradby/shared";
import Fastify, { type FastifyInstance } from "fastify";

export const VERSION = "0.0.0";

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: process.env.NODE_ENV !== "test" });

  await app.register(websocket);

  app.get("/api/health", async (): Promise<HealthResponse> => ({ status: "ok", version: VERSION }));

  app.get("/ws", { websocket: true }, (socket) => {
    socket.send(JSON.stringify({ type: "hello", version: VERSION }));
  });

  return app;
}
