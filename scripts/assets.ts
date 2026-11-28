/**
 * `pnpm assets`: generates the assets listed in assets/manifest.json that do not exist yet.
 *
 *   pnpm assets --dry-run                    list what is missing, generate nothing
 *   pnpm assets --trial [--provider=recraft] generate the trial set into assets/trial/<provider>/ for review
 *   pnpm assets [--type=ground,gate]         generate every missing asset (of the given types), once the trial is approved
 *   pnpm assets --refit [--type=...]         re-trim and re-size files already generated, without calling any API
 *
 * Providers: OpenAI GPT Image (OPENAI_API_KEY) and Recraft (RECRAFT_API_KEY); keys live in .env.
 * Style consistency: the anchor asset is generated first, other sprites get it as a style reference.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";

interface AssetEntry {
  id: string;
  type: string;
  prompt: string;
  size: { width: number; height: number };
  path: string;
  /** Part of the trial set the owner reviews before the full set is generated. */
  trial?: boolean;
  /** "opaque" for textures that fill the whole image; sprites are transparent. */
  background?: "transparent" | "opaque";
  /** False when the anchor would only mislead, e.g. for a flat texture. */
  reference?: boolean;
  /** Another asset to follow instead of the anchor, e.g. a wall section follows its gate. Listed after it. */
  referenceId?: string;
  /** Crop the transparent margin, so the image is exactly the sprite. */
  trim?: boolean;
  /** Longest side in pixels of the file the client loads. */
  maxSize?: number;
  /** "wall": shear a wall section so its foot runs at the exact isometric slope. */
  align?: "wall";
}

interface Manifest {
  style: string;
  /** The asset generated first; every other asset follows its style. */
  anchor: string;
  /** Set once the owner has confirmed the trial set holds one consistent style. */
  trialApproved?: boolean;
  assets: AssetEntry[];
}

type Provider = (prompt: string, asset: AssetEntry, reference: Buffer | null) => Promise<Buffer>;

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

/** Pixels at or below this alpha count as background when trimming. */
const TRIM_ALPHA = 8;

function requireKey(name: string): string {
  const key = process.env[name];
  if (!key) throw new Error(`${name} is not set; add it to .env (see .env.example).`);
  return key;
}

async function failIfBad(response: Response, what: string): Promise<void> {
  if (!response.ok) throw new Error(`${what} failed: ${response.status} ${await response.text()}`);
}

/** OpenAI GPT Image: transparent background natively; the reference goes through the edits endpoint. */
const openai: Provider = async (prompt, asset, reference) => {
  const key = requireKey("OPENAI_API_KEY");
  const common = {
    model: process.env.OPENAI_IMAGE_MODEL ?? "gpt-image-2.5-sunburst",
    prompt,
    size: `${asset.size.width}x${asset.size.height}`,
    quality: process.env.ASSET_QUALITY ?? "medium",
    background: asset.background ?? "transparent",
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
const recraft: Provider = async (prompt, asset, reference) => {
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
  const styled = reference !== null && recraftStyleId !== null;
  const generated = await fetch(`${api}/images/generations`, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({
      prompt,
      model: styled ? "recraftv4_styles" : (process.env.RECRAFT_MODEL ?? "recraftv4_1"),
      ...(styled ? { style_id: recraftStyleId } : {}),
      size: "1:1",
      response_format: "url",
      image_format: "png",
    }),
  });
  await failIfBad(generated, "Recraft image");
  let imageUrl = ((await generated.json()) as { data: { url: string }[] }).data[0]?.url;
  if (!imageUrl) throw new Error("Recraft returned no image");
  if (asset.background !== "opaque") {
    const cutout = await fetch(`${api}/images/removeBackground`, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ image_url: imageUrl, image_format: "png", response_format: "url" }),
    });
    await failIfBad(cutout, "Recraft background removal");
    imageUrl = ((await cutout.json()) as { image: { url: string } }).image.url;
  }
  const file = await fetch(imageUrl);
  await failIfBad(file, "Recraft download");
  return Buffer.from(await file.arrayBuffer());
};

const providers: Record<string, Provider> = { openai, recraft };

/** Shrinks an image so neither side exceeds `maxSize`, averaging the source pixels under each new one. */
function shrink(png: PNG, maxSize: number): PNG {
  const factor = Math.max(png.width, png.height) / maxSize;
  if (factor <= 1) return png;
  const out = new PNG({ width: Math.round(png.width / factor), height: Math.round(png.height / factor) });
  for (let y = 0; y < out.height; y++) {
    const sy0 = Math.floor(y * factor);
    const sy1 = Math.min(png.height, Math.max(sy0 + 1, Math.floor((y + 1) * factor)));
    for (let x = 0; x < out.width; x++) {
      const sx0 = Math.floor(x * factor);
      const sx1 = Math.min(png.width, Math.max(sx0 + 1, Math.floor((x + 1) * factor)));
      // Weighted by alpha, so transparent pixels do not darken the edges.
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const i = (sy * png.width + sx) * 4;
          const alpha = png.data[i + 3] ?? 0;
          r += (png.data[i] ?? 0) * alpha;
          g += (png.data[i + 1] ?? 0) * alpha;
          b += (png.data[i + 2] ?? 0) * alpha;
          a += alpha;
          n++;
        }
      }
      const o = (y * out.width + x) * 4;
      out.data[o] = a ? Math.round(r / a) : 0;
      out.data[o + 1] = a ? Math.round(g / a) : 0;
      out.data[o + 2] = a ? Math.round(b / a) : 0;
      out.data[o + 3] = Math.round(a / n);
    }
  }
  return out;
}

/** The isometric slope: a line along a grid axis drops half a pixel per pixel across. */
const ISO_SLOPE = 0.5;

/**
 * Shears a straight wall section (running from the upper left to the lower right) so its foot runs at exactly
 * the isometric slope. Painted walls come out a little steeper or flatter, and sections laid end to end would
 * then step at every joint. Measures the lowest opaque pixel of each column in the middle of the image.
 */
function alignWall(png: PNG): PNG {
  const points: [number, number][] = [];
  for (let x = Math.floor(png.width * 0.15); x < png.width * 0.85; x++) {
    for (let y = png.height - 1; y >= 0; y--) {
      if ((png.data[(y * png.width + x) * 4 + 3] ?? 0) > 128) {
        points.push([x, y]);
        break;
      }
    }
  }
  if (points.length < 2) return png;
  const mx = points.reduce((s, [x]) => s + x, 0) / points.length;
  const my = points.reduce((s, [, y]) => s + y, 0) / points.length;
  const slope =
    points.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / points.reduce((s, [x]) => s + (x - mx) ** 2, 0);
  const shift = (x: number) => Math.round((ISO_SLOPE - slope) * (x - png.width / 2));
  const lowest = Math.min(shift(0), shift(png.width - 1));
  const highest = Math.max(shift(0), shift(png.width - 1));
  const out = new PNG({ width: png.width, height: png.height + highest - lowest });
  for (let x = 0; x < png.width; x++) {
    const dy = shift(x) - lowest;
    for (let y = 0; y < png.height; y++) {
      const from = (y * png.width + x) * 4;
      const to = ((y + dy) * out.width + x) * 4;
      for (let c = 0; c < 4; c++) out.data[to + c] = png.data[from + c] ?? 0;
    }
  }
  return trim(out);
}

/** What the client loads: trimmed to the sprite when asked, and no bigger than the map ever shows it. */
function fitForClient(image: Buffer, asset: AssetEntry): Buffer {
  let png: PNG = PNG.sync.read(image);
  if (asset.trim) png = trim(png);
  if (asset.align === "wall") png = alignWall(png);
  return PNG.sync.write(asset.maxSize ? shrink(png, asset.maxSize) : png);
}

/** Crops the fully transparent margin around a sprite. */
function trim(png: PNG): PNG {
  let minX = png.width;
  let minY = png.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      if ((png.data[(y * png.width + x) * 4 + 3] ?? 0) <= TRIM_ALPHA) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  if (maxX < 0) return png;
  const out = new PNG({ width: maxX - minX + 1, height: maxY - minY + 1 });
  PNG.bitblt(png, out, minX, minY, out.width, out.height, 0, 0);
  return out;
}

async function main() {
  const provider = providers[providerName];
  if (!provider) throw new Error(`Unknown provider "${providerName}"; use ${Object.keys(providers).join(" or ")}.`);
  const trial = flag("trial");
  const types = option("type")?.split(",");
  const target = (asset: AssetEntry) =>
    join(root, trial ? join("assets", "trial", providerName, `${asset.id}.png`) : asset.path);

  const selected = manifest.assets.filter((a) => (!trial || a.trial) && (!types || types.includes(a.type)));
  if (flag("refit")) {
    // Re-applies trim and size to files already generated, e.g. after maxSize changed. Costs nothing.
    for (const asset of selected.filter((a) => existsSync(target(a)))) {
      writeFileSync(target(asset), fitForClient(readFileSync(target(asset)), asset));
      console.log(`refit ${asset.id}`);
    }
    return;
  }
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
  const needsAnchor = missing.some((a) => a.id !== anchor.id && a.reference !== false);
  if (needsAnchor && !missing.includes(anchor) && !existsSync(target(anchor))) missing.unshift(anchor);
  // The anchor goes first, so everything else can follow its style.
  const ordered = [...missing].sort((a, b) => Number(b.id === anchor.id) - Number(a.id === anchor.id));
  const referenceOf = (asset: AssetEntry): Buffer | null => {
    if (asset.id === anchor.id || asset.reference === false) return null;
    const source = asset.referenceId ? manifest.assets.find((a) => a.id === asset.referenceId) : anchor;
    if (!source) throw new Error(`${asset.id} follows ${asset.referenceId}, which is not in the manifest`);
    if (!existsSync(target(source))) throw new Error(`${asset.id} follows ${source.id}; generate that first`);
    return readFileSync(target(source));
  };
  for (const [i, asset] of ordered.entries()) {
    const reference = referenceOf(asset);
    const prompt = [manifest.style, asset.prompt, reference ? REFERENCE_NOTE : ""].filter(Boolean).join("\n");
    process.stdout.write(`[${i + 1}/${ordered.length}] ${asset.id} … `);
    const image = await provider(prompt, asset, reference);
    mkdirSync(dirname(target(asset)), { recursive: true });
    writeFileSync(target(asset), trial ? image : fitForClient(image, asset));
    console.log("ok");
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
