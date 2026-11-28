import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { sessions, users } from "../db/schema.ts";
import { hashPassword, verifyPassword } from "./password.ts";

export const SESSION_COOKIE = "hradby_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface User {
  id: string;
  username: string;
}

export type AccountError = "username_taken" | "invalid_credentials";

const hashToken = (token: string) => createHash("sha256").update(token).digest("base64url");
const usernameKey = (username: string) => username.normalize("NFKC").toLowerCase();

export class Accounts {
  constructor(private readonly db: Db) {}

  async register(username: string, password: string): Promise<{ ok: true; user: User } | { ok: false; error: AccountError }> {
    const key = usernameKey(username);
    const passwordHash = await hashPassword(password);
    const [row] = await this.db
      .insert(users)
      .values({ username: username.normalize("NFKC"), usernameKey: key, passwordHash })
      .onConflictDoNothing({ target: users.usernameKey })
      .returning({ id: users.id, username: users.username });
    return row ? { ok: true, user: row } : { ok: false, error: "username_taken" };
  }

  async login(username: string, password: string): Promise<{ ok: true; user: User } | { ok: false; error: AccountError }> {
    const [row] = await this.db.select().from(users).where(eq(users.usernameKey, usernameKey(username)));
    // Verify against a dummy hash when the user is unknown, so timing does not reveal which usernames exist.
    const valid = await verifyPassword(password, row?.passwordHash ?? DUMMY_HASH);
    return row && valid ? { ok: true, user: { id: row.id, username: row.username } } : { ok: false, error: "invalid_credentials" };
  }

  async createSession(userId: string, now: number): Promise<{ token: string; expiresAt: number }> {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = now + SESSION_TTL_MS;
    await this.db.insert(sessions).values({ id: hashToken(token), userId, expiresAt: new Date(expiresAt) });
    return { token, expiresAt };
  }

  async userForSession(token: string | undefined, now: number): Promise<User | null> {
    if (!token) return null;
    const [row] = await this.db
      .select({ id: users.id, username: users.username })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.id, hashToken(token)), gt(sessions.expiresAt, new Date(now))));
    return row ?? null;
  }

  async deleteSession(token: string | undefined): Promise<void> {
    if (token) await this.db.delete(sessions).where(eq(sessions.id, hashToken(token)));
  }
}

const DUMMY_HASH = await hashPassword(randomBytes(16).toString("hex"));
