import { buildRequestSchema, type ApiError } from "@hradby/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { GameService, ServiceResult } from "../game/service.ts";

export interface GameRoutesOptions {
  service: GameService;
  /** Runs due events before each request so reads never see a finished event as pending. */
  catchUp: () => Promise<void>;
  /** M1 has a single dev player; accounts arrive in M2. */
  player: { houseId: string; cityId: string };
}

const upgradeParamsSchema = z.object({ buildingId: z.uuid() });

function send<T>(reply: FastifyReply, result: ServiceResult<T>) {
  if (result.ok) return reply.send(result.value);
  const status = result.error === "not_found" ? 404 : 409;
  return reply.status(status).send({ error: result.error } satisfies ApiError);
}

function invalid(reply: FastifyReply) {
  return reply.status(400).send({ error: "invalid_request" } satisfies ApiError);
}

export async function gameRoutes(app: FastifyInstance, { service, catchUp, player }: GameRoutesOptions) {
  app.addHook("preHandler", async () => {
    await catchUp();
  });

  app.get("/api/city", async (_request, reply) => {
    const city = await service.getCity(player.cityId);
    return city ? reply.send(city) : reply.status(404).send({ error: "not_found" } satisfies ApiError);
  });

  app.get("/api/house", async (_request, reply) => {
    const house = await service.getHouse(player.houseId);
    return house ? reply.send(house) : reply.status(404).send({ error: "not_found" } satisfies ApiError);
  });

  app.post("/api/house/build", async (request, reply) => {
    const body = buildRequestSchema.safeParse(request.body);
    if (!body.success) return invalid(reply);
    return send(reply, await service.build(player.houseId, body.data.plotId, body.data.type));
  });

  app.post("/api/house/buildings/:buildingId/upgrade", async (request, reply) => {
    const params = upgradeParamsSchema.safeParse(request.params);
    if (!params.success) return invalid(reply);
    return send(reply, await service.upgrade(player.houseId, params.data.buildingId));
  });
}
