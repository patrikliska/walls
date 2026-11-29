import {
  acceptOfferSchema,
  buildRequestSchema,
  shareOfferSchema,
  shareTradeSchema,
  contributionRequestSchema,
  defenseRequestSchema,
  loanRequestSchema,
  orderRequestSchema,
  proposalActionSchema,
  retinueRequestSchema,
  voteRequestSchema,
} from "@hradby/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { ServiceResult } from "../game/service.ts";
import { currentUser, houseOf, sendError, statusFor, type GameContext, type PlayerHouse } from "./context.ts";

const buildingParams = z.object({ buildingId: z.uuid() });
const orderParams = z.object({ orderId: z.uuid() });
const proposalParams = z.object({ proposalId: z.uuid() });
const campaignParams = z.object({ campaignId: z.uuid() });
const offerParams = z.object({ offerId: z.uuid() });
const loanParams = z.object({ loanId: z.uuid() });

declare module "fastify" {
  interface FastifyRequest {
    house: PlayerHouse;
  }
}

function send<T>(reply: FastifyReply, result: ServiceResult<T>) {
  return result.ok ? reply.send(result.value) : sendError(reply, statusFor(result.error), result.error);
}

/** Routes that act for the signed-in player's house in the current world. */
export async function gameRoutes(app: FastifyInstance, ctx: GameContext) {
  const { service, council, war, influence, debts } = ctx;
  app.decorateRequest("house", null as unknown as PlayerHouse);

  app.addHook("preHandler", async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await currentUser(ctx, request);
    if (!user) return sendError(reply, 401, "unauthorized");
    const house = await houseOf(ctx, user.id);
    if (!house) return sendError(reply, 404, "no_house");
    request.house = house;
    await ctx.catchUp();
  });

  app.get("/api/city", async (request, reply) => {
    const city = await service.getCity(request.house.cityId);
    return city ? reply.send(city) : sendError(reply, 404, "not_found");
  });

  app.get("/api/house", async (request, reply) => {
    const house = await service.getHouse(request.house.id);
    return house ? reply.send(house) : sendError(reply, 404, "not_found");
  });

  app.get("/api/treasury", async (request, reply) => {
    const treasury = await service.getTreasury(request.house.cityId);
    return treasury ? reply.send(treasury) : sendError(reply, 404, "not_found");
  });

  app.get("/api/market", async (request, reply) => {
    return reply.send(await service.getMarket(request.house.cityId, request.house.id));
  });

  app.post("/api/house/build", async (request, reply) => {
    const body = buildRequestSchema.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await service.build(request.house.id, body.data.plotId, body.data.type));
  });

  app.post("/api/house/buildings/:buildingId/upgrade", async (request, reply) => {
    const params = buildingParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await service.upgrade(request.house.id, params.data.buildingId));
  });

  app.post("/api/market/orders", async (request, reply) => {
    const body = orderRequestSchema.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await service.placeOrder(request.house.id, body.data));
  });

  app.delete("/api/market/orders/:orderId", async (request, reply) => {
    const params = orderParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await service.cancelOrder(request.house.id, params.data.orderId));
  });

  app.get("/api/council", async (request, reply) => {
    return reply.send(await council.getCouncil(request.house.cityId, request.house.id));
  });

  app.post("/api/council/proposals", async (request, reply) => {
    const body = proposalActionSchema.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await council.propose(request.house.id, body.data));
  });

  app.post("/api/council/proposals/:proposalId/vote", async (request, reply) => {
    const params = proposalParams.safeParse(request.params);
    const body = voteRequestSchema.safeParse(request.body);
    if (!params.success || !body.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await council.vote(request.house.id, params.data.proposalId, body.data.choice));
  });

  app.get("/api/war", async (request, reply) => {
    return reply.send(await war.getWar(request.house.cityId, request.house.id));
  });

  app.get("/api/war/sieges/:campaignId", async (request, reply) => {
    const params = campaignParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 400, "invalid_request");
    const siege = await war.getSiege(params.data.campaignId, request.house.cityId, request.house.id);
    return siege ? reply.send(siege) : sendError(reply, 404, "not_found");
  });

  app.post("/api/house/retinue", async (request, reply) => {
    const body = retinueRequestSchema.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await war.changeRetinue(request.house.id, body.data));
  });

  app.post("/api/house/defense", async (request, reply) => {
    const body = defenseRequestSchema.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await war.setDefense(request.house.id, body.data));
  });

  app.post("/api/war/campaigns/:campaignId/contribution", async (request, reply) => {
    const params = campaignParams.safeParse(request.params);
    const body = contributionRequestSchema.safeParse(request.body);
    if (!params.success || !body.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await war.contribute(request.house.id, params.data.campaignId, body.data.men));
  });

  /** Live updates: the server says what changed, the client fetches it. */
  // ---- Influence (M7)

  app.get("/api/influence", async (request, reply) => {
    const view = await influence.getInfluence(request.house.cityId, request.house.id);
    return view ? reply.send(view) : sendError(reply, 404, "not_found");
  });

  app.post("/api/shares/buy", async (request, reply) => {
    const body = shareTradeSchema.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await influence.buyFromNpc(request.house.id, body.data));
  });

  app.post("/api/shares/sell", async (request, reply) => {
    const body = shareTradeSchema.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await influence.sellToNpc(request.house.id, body.data));
  });

  app.post("/api/shares/offers", async (request, reply) => {
    const body = shareOfferSchema.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await influence.offer(request.house.id, body.data));
  });

  app.post("/api/shares/offers/:offerId/accept", async (request, reply) => {
    const params = offerParams.safeParse(request.params);
    const body = acceptOfferSchema.safeParse(request.body);
    if (!params.success || !body.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await influence.accept(request.house.id, params.data.offerId, body.data.count));
  });

  app.delete("/api/shares/offers/:offerId", async (request, reply) => {
    const params = offerParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await influence.withdraw(request.house.id, params.data.offerId));
  });

  app.post("/api/lord", async (request, reply) => send(reply, await influence.declareLord(request.house.id)));

  // ---- Debts (M8)

  app.get("/api/loans", async (request, reply) => {
    return reply.send(await debts.getLoans(request.house.cityId, request.house.id));
  });

  app.post("/api/loans", async (request, reply) => {
    const body = loanRequestSchema.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await debts.request(request.house.id, body.data));
  });

  app.post("/api/loans/:loanId/fund", async (request, reply) => {
    const params = loanParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await debts.fund(request.house.id, params.data.loanId));
  });

  app.post("/api/loans/:loanId/repay", async (request, reply) => {
    const params = loanParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await debts.repay(request.house.id, params.data.loanId));
  });

  app.post("/api/loans/:loanId/withdraw", async (request, reply) => {
    const params = loanParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 400, "invalid_request");
    return send(reply, await debts.withdraw(request.house.id, params.data.loanId));
  });

  app.get("/ws", { websocket: true }, (socket, request) => {
    const leave = ctx.hub.add(socket, request.house.cityId, request.house.id);
    socket.on("close", leave);
  });
}
