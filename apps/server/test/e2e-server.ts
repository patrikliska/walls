/**
 * Starts the server for the Playwright run on a fresh database <name>_e2e.
 * Run with `pnpm --filter @hradby/server e2e:server`.
 */
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { testDatabaseUrl } from "./db-url.ts";

const url = new URL(testDatabaseUrl().replace(/_test(\?|$)/, "_e2e$1"));
const name = url.pathname.slice(1);
const admin = new URL(url);
admin.pathname = "/postgres";

const client = new pg.Client(admin.toString());
await client.connect();
await client.query(`drop database if exists "${name}" with (force)`);
await client.query(`create database "${name}"`);
await client.end();

const db = drizzle(url.toString());
await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
await db.$client.end();

process.env.DATABASE_URL = url.toString();
process.env.SERVER_PORT ??= "3100";
await import("../src/main.ts");
