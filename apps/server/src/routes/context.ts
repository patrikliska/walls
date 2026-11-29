import type { FastifyReply, FastifyRequest } from "fastify";
import { and, eq } from "drizzle-orm";
import type { ApiError, ApiErrorCode } from "@hradby/shared";
import { SESSION_COOKIE, type Accounts, type User } from "../auth/accounts.ts";
import type { Clock } from "../clock.ts";
import type { Db } from "../db/client.ts";
import { houses } from "../db/schema.ts";
import type { CouncilService } from "../game/council.ts";
import type { DebtService } from "../game/debts.ts";
import type { InfluenceService } from "../game/influence.ts";
import type { GameService } from "../game/service.ts";
import { currentWorldId } from "../game/setup.ts";
import type { WarService } from "../game/war.ts";
import type { WorldService } from "../game/world.ts";
import type { LiveHub } from "../live/hub.ts";

export interface GameContext {
  db: Db;
  clock: Clock;
  service: GameService;
  council: CouncilService;
  war: WarService;
  world: WorldService;
  influence: InfluenceService;
  debts: DebtService;
  accounts: Accounts;
  hub: LiveHub;
  /** Runs due events before a request, so reads never see a finished event as pending. */
  catchUp: () => Promise<void>;
  /** Mark the session cookie Secure (production behind HTTPS). */
  secureCookies: boolean;
}

export interface PlayerHouse {
  id: string;
  name: string;
  cityId: string;
}

export function sendError(reply: FastifyReply, status: number, error: ApiErrorCode) {
  return reply.status(status).send({ error } satisfies ApiError);
}

export function statusFor(error: ApiErrorCode): number {
  switch (error) {
    case "invalid_request":
      return 400;
    case "unauthorized":
    case "invalid_credentials":
      return 401;
    case "not_found":
    case "no_house":
      return 404;
    default:
      return 409;
  }
}

export async function currentUser(ctx: GameContext, request: FastifyRequest): Promise<User | null> {
  return ctx.accounts.userForSession(request.cookies[SESSION_COOKIE], ctx.clock.now());
}

/** The user's house in the current world (the newest; a new one starts after each season). */
export async function houseOf(ctx: GameContext, userId: string): Promise<PlayerHouse | null> {
  const worldId = await currentWorldId(ctx.db);
  if (!worldId) return null;
  const [row] = await ctx.db
    .select({ id: houses.id, name: houses.name, cityId: houses.cityId })
    .from(houses)
    .where(and(eq(houses.worldId, worldId), eq(houses.userId, userId)));
  return row ?? null;
}
