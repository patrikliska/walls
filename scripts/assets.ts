/**
 * `pnpm assets`: generates the assets listed in assets/manifest.json that do not exist yet.
 *
 *   pnpm assets --dry-run                    list what is missing, generate nothing
 *   pnpm assets --trial [--provider=recraft] generate the trial set into assets/trial/<provider>/ for review
 *   pnpm assets [--provider=openai]          generate every missing asset (only once the trial is approved)
 *
 * Providers: OpenAI GPT Image (OPENAI_API_KEY) and Recraft (RECRAFT_API_KEY); keys live in .env.
 * Style consistency: the anchor asset is generated first, every other image gets it as a style reference.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

interface AssetEntry {
  id: string;
  type: string;
  prompt: string;
  size: { width: number; height: number };
  path: string;
  /** Part of the trial set the owner reviews before the full set is generated. */
  trial?: boolean;
}

interface Manifest {
  style: string;
  /** The asset generated first; every other asset follows its style. */
  anchor: string;
  /** Set once the owner has confirmed the trial set holds one consistent style. */
  trialApproved?: boolean;
  assets: AssetEntry[];
}

type Provider = (prompt: string, size: AssetEntry["size"], reference: Buffer | null) => Promise<Buffer>;

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));
const manifest = JSON.parse(readFileSync(join(root, "assets", "manifest.json"), "utf8")) as Manifest;

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const providerName = option("provider") ?? process.env.ASSET_PROVIDER ?? "openai";

const REFERENCE_NOTE =
  "Match the reference image in art style, rendering, palette, lighting, isometric angle and scale of the plot only. " +
  "Do not copy its building: the shape and silhouette must follow the description above.";

function requireKey(name: string): string {
  const key = process.env[name];
  if (!key) throw new Error(`${name} is not set; add it to .env (see .env.example).`);
  return key;
}

async function failIfBad(response: Response, what: string): Promise<void> {
  if (!response.ok) throw new Error(`${what} failed: ${response.status} ${await response.text()}`);
}

/** OpenAI GPT Image: transparent background natively; the reference goes through the edits endpoint. */
const openai: Provider = async (prompt, size, reference) => {
  const key = requireKey("OPENAI_API_KEY");
  const common = {
    model: process.env.OPENAI_IMAGE_MODEL ?? "gpt-image-2.5-sunburst",
    prompt,
    size: `${size.width}x${size.height}`,
    quality: process.env.ASSET_QUALITY ?? "medium",
    background: "transparent",
    output_format: "png",
  };
  let response: Response;
  if (reference) {
    const form = new FormData();
    for (const [k, v] of Object.entries(common)) form.append(k, v);
    form.append("image[]", new Blob([new Uint8Array(reference)], { type: "image/png" }), "reference.png");
    response = await fetch("https://api.openai.com/v1/images/edits", {
      method: "POST",
      headers: { authorization: `Bearer ${key}` },
      body: form,
    });
  } else {
    response = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ ...common, n: 1 }),
    });
  }
  await failIfBad(response, "OpenAI image");
  const body = (await response.json()) as { data?: { b64_json?: string }[] };
  const b64 = body.data?.[0]?.b64_json;
  if (!b64) throw new Error("OpenAI returned no image");
  return Buffer.from(b64, "base64");
};

/** Recraft: a custom style made from the anchor keeps the set consistent; the background is removed afterwards. */
let recraftStyleId: string | null = null;
const recraft: Provider = async (prompt, _size, reference) => {
  const key = requireKey("RECRAFT_API_KEY");
  const api = "https://external.api.recraft.ai/v1";
  const auth = { authorization: `Bearer ${key}` };
  if (reference && !recraftStyleId) {
    const form = new FormData();
    form.append("file1", new Blob([new Uint8Array(reference)], { type: "image/png" }), "anchor.png");
    const created = await fetch(`${api}/styles`, { method: "POST", headers: auth, body: form });
    await failIfBad(created, "Recraft style");
    recraftStyleId = ((await created.json()) as { id: string }).id;
  }
  const generated = await fetch(`${api}/images/generations`, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({
      prompt,
      model: recraftStyleId ? "recraftv4_styles" : (process.env.RECRAFT_MODEL ?? "recraftv4_1"),
      ...(recraftStyleId ? { style_id: recraftStyleId } : {}),
      size: "1:1",
      response_format: "url",
      image_format: "png",
    }),
  });
  await failIfBad(generated, "Recraft image");
  const imageUrl = ((await generated.json()) as { data: { url: string }[] }).data[0]?.url;
  if (!imageUrl) throw new Error("Recraft returned no image");
  const cutout = await fetch(`${api}/images/removeBackground`, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({ image_url: imageUrl, image_format: "png", response_format: "url" }),
  });
  await failIfBad(cutout, "Recraft background removal");
  const finalUrl = ((await cutout.json()) as { image: { url: string } }).image.url;
  const file = await fetch(finalUrl);
  await failIfBad(file, "Recraft download");
  return Buffer.from(await file.arrayBuffer());
};

const providers: Record<string, Provider> = { openai, recraft };

async function main() {
  const provider = providers[providerName];
  if (!provider) throw new Error(`Unknown provider "${providerName}"; use ${Object.keys(providers).join(" or ")}.`);
  const trial = flag("trial");
  const target = (asset: AssetEntry) =>
    join(root, trial ? join("assets", "trial", providerName, `${asset.id}.png`) : asset.path);

  const selected = manifest.assets.filter((a) => !trial || a.trial);
  const missing = selected.filter((a) => !existsSync(target(a)));
  console.log(`${missing.length} of ${selected.length} ${trial ? "trial " : ""}assets missing.`);
  if (flag("dry-run")) {
    for (const asset of missing) console.log(`  ${asset.id} -> ${target(asset)}`);
    return;
  }
  if (!trial && !manifest.trialApproved) {
    console.log('The full set waits for the owner to approve the trial: run "pnpm assets --trial" first.');
    return;
  }

  const anchor = manifest.assets.find((a) => a.id === manifest.anchor);
  if (!anchor) throw new Error(`Anchor ${manifest.anchor} is not in the manifest`);
  // The anchor goes first, so everything else can follow its style.
  const ordered = [...missing].sort((a, b) => Number(b.id === anchor.id) - Number(a.id === anchor.id));
  for (const [i, asset] of ordered.entries()) {
    const reference = asset.id === anchor.id ? null : readFileSync(target(anchor));
    const prompt = [manifest.style, asset.prompt, reference ? REFERENCE_NOTE : ""].filter(Boolean).join("\n");
    process.stdout.write(`[${i + 1}/${ordered.length}] ${asset.id} … `);
    const image = await provider(prompt, asset.size, reference);
    mkdirSync(dirname(target(asset)), { recursive: true });
    writeFileSync(target(asset), image);
    console.log("ok");
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
