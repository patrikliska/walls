import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Tests use their own database next to the dev one: <name>_test. */
export function testDatabaseUrl(): string {
  const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
  if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL is not set. Copy .env.example to .env and start `docker compose up -d db`.");
  const url = new URL(base);
  url.pathname = `${url.pathname.replace(/^\//, "")}_test`;
  return url.toString();
}
