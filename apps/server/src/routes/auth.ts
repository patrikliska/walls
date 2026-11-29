import { BALANCE, isCamp } from "@hradby/rules";
import { credentialsSchema, foundRequestSchema, joinRequestSchema, type MeView, type WorldCityView } from "@hradby/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { SESSION_COOKIE, SESSION_TTL_MS } from "../auth/accounts.ts";
import { currentWorldId, foundCity, joinWorld, listCities } from "../game/setup.ts";
import { currentUser, houseOf, sendError, type GameContext } from "./context.ts";

export async function authRoutes(app: FastifyInstance, ctx: GameContext) {
  const setSession = async (reply: FastifyReply, userId: string) => {
    const { token } = await ctx.accounts.createSession(userId, ctx.clock.now());
    reply.setCookie(SESSION_COOKIE, token, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: ctx.secureCookies,
      maxAge: SESSION_TTL_MS / 1000,
    });
  };

  const me = async (userId: string, username: string): Promise<MeView> => ({
    user: { id: userId, username },
    house: await houseOf(ctx, userId),
  });

  app.post("/api/auth/register", async (request, reply) => {
    const body = credentialsSchema.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, "invalid_request");
    const result = await ctx.accounts.register(body.data.username, body.data.password);
    if (!result.ok) return sendError(reply, 409, result.error);
    await setSession(reply, result.user.id);
    return reply.send(await me(result.user.id, result.user.username));
  });

  app.post("/api/auth/login", async (request, reply) => {
    const body = credentialsSchema.safeParse(request.body);
    // Malformed credentials get the same answer as wrong ones.
    if (!body.success) return sendError(reply, 401, "invalid_credentials");
    const result = await ctx.accounts.login(body.data.username, body.data.password);
    if (!result.ok) return sendError(reply, 401, result.error);
    await setSession(reply, result.user.id);
    return reply.send(await me(result.user.id, result.user.username));
  });

  app.post("/api/auth/logout", async (request, reply) => {
    await ctx.accounts.deleteSession(request.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return reply.status(204).send();
  });

  app.get("/api/auth/me", async (request, reply) => {
    const user = await currentUser(ctx, request);
    if (!user) return sendError(reply, 401, "unauthorized");
    return reply.send(await me(user.id, user.username));
  });

  /** The current world for a signed-in user, with or without a house in it. */
  const worldOf = async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await currentUser(ctx, request);
    if (!user) {
      sendError(reply, 401, "unauthorized");
      return null;
    }
    await ctx.catchUp();
    const worldId = await currentWorldId(ctx.db);
    if (!worldId) {
      sendError(reply, 404, "not_found");
      return null;
    }
    return { user, worldId };
  };

  app.get("/api/world/cities", async (request, reply) => {
    const found = await worldOf(request, reply);
    if (!found) return reply;
    const rows = await listCities(ctx.db, found.worldId);
    return reply.send(
      rows.map(({ site: _site, wallsLevel, ...c }) => ({
        ...c,
        maxHouses: BALANCE.city.maxHouses,
        camp: isCamp(wallsLevel),
      })) satisfies WorldCityView[],
    );
  });

  app.get("/api/world/region", async (request, reply) => {
    const found = await worldOf(request, reply);
    if (!found) return reply;
    const house = await houseOf(ctx, found.user.id);
    return reply.send(await ctx.world.getRegion(found.worldId, house?.cityId ?? null));
  });

  app.get("/api/world/season", async (request, reply) => {
    const found = await worldOf(request, reply);
    if (!found) return reply;
    const house = await houseOf(ctx, found.user.id);
    return reply.send(await ctx.world.getSeason(found.worldId, house?.cityId ?? null));
  });

  app.post("/api/world/found", async (request, reply) => {
    const found = await worldOf(request, reply);
    if (!found) return reply;
    const body = foundRequestSchema.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, "invalid_request");
    const result = await foundCity(ctx.db, found.worldId, found.user.id, body.data, ctx.clock.now());
    if (!result.ok) return sendError(reply, 409, result.error);
    // Every city sees the new city on the regional map.
    for (const c of await listCities(ctx.db, found.worldId)) ctx.hub.publish({ cityId: c.id, city: ["region", "season", "war"] });
    return reply.send(await me(found.user.id, found.user.username));
  });

  app.post("/api/world/join", async (request, reply) => {
    const found = await worldOf(request, reply);
    if (!found) return reply;
    const { user } = found;
    const body = joinRequestSchema.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, "invalid_request");
    const joined = await joinWorld(ctx.db, found.worldId, user.id, body.data.houseName, ctx.clock.now(), body.data.cityId);
    if (!joined.ok) return sendError(reply, joined.error === "not_found" ? 404 : 409, joined.error);
    ctx.hub.publish({ cityId: joined.cityId, city: ["city", "treasury"] });
    return reply.send(await me(user.id, user.username));
  });
}
