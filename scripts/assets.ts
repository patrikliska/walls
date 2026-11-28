/**
 * `pnpm assets`: generates assets listed in assets/manifest.json that do not exist yet.
 * Generation through the Ludo CLI is wired up in M6; until then this only reports what is missing.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

interface AssetEntry {
  id: string;
  type: string;
  prompt: string;
  size: { width: number; height: number };
  path: string;
}

interface Manifest {
  style: string;
  assets: AssetEntry[];
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "assets", "manifest.json"), "utf8")) as Manifest;

const missing = manifest.assets.filter((asset) => !existsSync(join(root, asset.path)));

if (missing.length === 0) {
  console.log(`All ${manifest.assets.length} assets are present.`);
} else {
  console.log(`Missing ${missing.length} of ${manifest.assets.length} assets:`);
  for (const asset of missing) {
    console.log(`  ${asset.id} -> ${asset.path}`);
  }
  console.log("Generation through the Ludo CLI arrives in M6.");
}
