/**
 * `pnpm assets`: generates the assets listed in assets/manifest.json that do not exist yet.
 *
 *   pnpm assets --dry-run                    list what is missing, generate nothing
 *   pnpm assets --trial [--provider=recraft] generate the trial set into assets/trial/<provider>/ for review
 *   pnpm assets [--type=ground,gate]         generate every missing asset (of the given types), once the trial is approved
 *   pnpm assets --refit [--type=...]         re-trim and re-size files already generated, without calling any API
 *   pnpm assets --id=home-1-*,decor-*        only the assets whose id matches (`*` matches anything)
 *
 * Brown and grey roofed buildings are recolored copies of the red-roofed one, made without an API call.
 * Masters are lossless PNG under assets/art/; every run also writes the WebP the client loads
 * (apps/client/public/assets/) for each master newer than it. `pnpm assets` alone brings them all up to date.
 *
 * Providers: OpenAI GPT Image (OPENAI_API_KEY) and Recraft (RECRAFT_API_KEY); keys live in .env.
 * Style consistency: the anchor asset is generated first, other sprites get it as a style reference.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import sharp from "sharp";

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
  /** Made from another asset without any API call: a copy with its red roof recolored. */
  derive?: { from: string; recolor: Recolor };
  /** A style reference image in the repo, followed instead of the anchor, e.g. approved concept art. */
  referencePath?: string;
  /** What to take from the reference, instead of the default note written for buildings. */
  referenceNote?: string;
  /** Crop the transparent margin, so the image is exactly the sprite. */
  trim?: boolean;
  /** Longest side in pixels of the file the client loads. */
  maxSize?: number;
  /** "wall-tile": turn a wall section into a seamless tile: foot level, cut to whole merlons, ends blended. */
  align?: "wall-tile";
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

/** The slope of a wall's foot: a line fitted through the lowest opaque pixel of each column in the middle. */
function footSlope(png: PNG): number {
  const points: [number, number][] = [];
  for (let x = Math.floor(png.width * 0.15); x < png.width * 0.85; x++) {
    for (let y = png.height - 1; y >= 0; y--) {
      if ((png.data[(y * png.width + x) * 4 + 3] ?? 0) > 128) {
        points.push([x, y]);
        break;
      }
    }
  }
  if (points.length < 2) return 0;
  const mx = points.reduce((s, [x]) => s + x, 0) / points.length;
  const my = points.reduce((s, [, y]) => s + y, 0) / points.length;
  return points.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / points.reduce((s, [x]) => s + (x - mx) ** 2, 0);
}

/** Shifts the columns of a wall section up or down so its foot runs at `target` slope, then trims it. */
function shearFoot(png: PNG, target: number): PNG {
  const slope = footSlope(png);
  const shift = (x: number) => Math.round((target - slope) * (x - png.width / 2));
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

/** Wall tiles get this much transparent margin above and below, so a repeating texture never bleeds edge to edge. */
const TILE_PAD = 2;

/**
 * Turns a painted wall section into a tile that repeats along the wall without a seam. Levels the foot, so the
 * client can repeat the tile sideways and shear it onto either wall direction. Then finds the stretch between
 * the painted ends that best matches what precedes it (a whole number of merlons), cuts it out, and cross-fades
 * its last columns into the columns before its start, so its right edge flows into its own left edge.
 * A section already levelled is a tile already, so running this again (--refit) changes nothing.
 */
function wallTile(png: PNG): PNG {
  if (Math.abs(footSlope(png)) < 0.08) return png;
  const flat = shearFoot(png, 0);
  const { width: w, height: h, data } = flat;
  // Keep clear of the painted ends (piers and their shadows), which take up to a fifth of each side.
  const fade = Math.round(w * 0.08);
  const start = Math.round(w * 0.22);
  const end = Math.round(w * 0.82);
  // Premultiplied, so transparent pixels count as nothing whatever their color.
  const px = (x: number, y: number, c: number) => {
    const i = (y * w + x) * 4;
    const alpha = (data[i + 3] ?? 0) / 255;
    return c === 3 ? alpha * 255 : (data[i + c] ?? 0) * alpha;
  };
  let best = { length: 0, cost: Infinity };
  for (let length = Math.round(w * 0.25); start + length <= end; length++) {
    let cost = 0;
    for (let j = 0; j < fade; j++) {
      for (let y = 0; y < h; y++) {
        for (let c = 0; c < 4; c++) cost += Math.abs(px(start - fade + j, y, c) - px(start + length - fade + j, y, c));
      }
    }
    // A slight preference for longer tiles, so the wall repeats less visibly.
    cost /= 1 + length / w;
    if (cost < best.cost) best = { length, cost };
  }
  const out = new PNG({ width: best.length, height: h + 2 * TILE_PAD });
  out.data.fill(0);
  for (let j = 0; j < best.length; j++) {
    const t = j < best.length - fade ? 0 : (j - (best.length - fade) + 1) / (fade + 1);
    for (let y = 0; y < h; y++) {
      const mixed = [0, 1, 2, 3].map((c) => (1 - t) * px(start + j, y, c) + t * px(start + j - best.length, y, c));
      const alpha = mixed[3] ?? 0;
      const o = ((y + TILE_PAD) * out.width + j) * 4;
      for (let c = 0; c < 3; c++) out.data[o + c] = alpha ? Math.round(((mixed[c] ?? 0) / alpha) * 255) : 0;
      out.data[o + 3] = Math.round(alpha);
    }
  }
  return out;
}

/** What the client loads: trimmed to the sprite when asked, and no bigger than the map ever shows it. */
function fitForClient(image: Buffer, asset: AssetEntry): Buffer {
  let png: PNG = PNG.sync.read(image);
  if (asset.trim) png = trim(png);
  if (asset.maxSize) png = shrink(png, asset.maxSize);
  // After shrinking, so the tile's ends still meet pixel for pixel.
  if (asset.align === "wall-tile") png = wallTile(png);
  return PNG.sync.write(png);
}

type Recolor = "brown" | "grey";

/** Roof colors of other houses' buildings, as hue (degrees), saturation and brightness factors. */
const ROOFS: Record<Recolor, { hue: number; saturation: number; value: number }> = {
  brown: { hue: 28, saturation: 0.55, value: 0.72 },
  // Warm grey, so it never reads as the blue of shared buildings.
  grey: { hue: 38, saturation: 0.14, value: 0.74 },
};

/**
 * Repaints the red roof tiles of a building in another house's roof color. Red-orange, saturated pixels change
 * fully, nearby hues and duller pixels fade out, so wood, plaster and stone keep their colors.
 */
function recolor(png: PNG, to: Recolor): PNG {
  const roof = ROOFS[to];
  const out = new PNG({ width: png.width, height: png.height });
  png.data.copy(out.data);
  for (let i = 0; i < out.data.length; i += 4) {
    const r = (out.data[i] ?? 0) / 255;
    const g = (out.data[i + 1] ?? 0) / 255;
    const b = (out.data[i + 2] ?? 0) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const s = max ? (max - min) / max : 0;
    if (max === min || max !== r) continue;
    // Hue in degrees, red at 0, from -60 to 60 where red is the strongest channel.
    const hue = (60 * (g - b)) / (max - min);
    // Roof tiles sit around 0–18°, timber and wood from about 22° up, which must keep their color.
    const red = Math.min(1, Math.max(0, (20 - Math.abs(hue - 6)) / 5));
    const weight = red * Math.min(1, Math.max(0, (s - 0.3) / 0.2)) * Math.min(1, Math.max(0, (max - 0.15) / 0.15));
    if (weight <= 0) continue;
    const [nr, ng, nb] = hsv(roof.hue, s * roof.saturation, max * roof.value);
    out.data[i] = Math.round(255 * (r + (nr - r) * weight));
    out.data[i + 1] = Math.round(255 * (g + (ng - g) * weight));
    out.data[i + 2] = Math.round(255 * (b + (nb - b) * weight));
  }
  return out;
}

function hsv(h: number, s: number, v: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [f(5), f(3), f(1)];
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
  const trial = flag("trial");
  const types = option("type")?.split(",");
  const target = (asset: AssetEntry) =>
    join(root, trial ? join("assets", "trial", providerName, `${asset.id}.png`) : asset.path);

  // --id=home-1-*,decor-*: only these ids, `*` matching anything.
  const ids = option("id")
    ?.split(",")
    .map((p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*")}$`));
  const selected = manifest.assets.filter(
    (a) => (!trial || a.trial) && (!types || types.includes(a.type)) && (!ids || ids.some((r) => r.test(a.id))),
  );
  if (flag("refit")) {
    // Re-applies trim and size to files already generated, e.g. after maxSize changed. Costs nothing.
    for (const asset of selected.filter((a) => existsSync(target(a)))) {
      writeFileSync(target(asset), fitForClient(readFileSync(target(asset)), asset));
      console.log(`refit ${asset.id}`);
    }
    await exportForClient(selected);
    return;
  }
  const absent = selected.filter((a) => !existsSync(target(a)));
  console.log(`${absent.length} of ${selected.length} ${trial ? "trial " : ""}assets missing.`);
  if (flag("dry-run")) {
    for (const asset of absent) console.log(`  ${asset.id} -> ${target(asset)}`);
    return;
  }
  const derived = absent.filter((a) => a.derive);
  const missing = absent.filter((a) => !a.derive);
  try {
    await generateAll(missing, trial, target);
  } finally {
    // Copies of whatever was generated, even when some images failed.
    for (const asset of derived) {
      const source = manifest.assets.find((a) => a.id === asset.derive?.from);
      if (!source || !asset.derive || !existsSync(target(source))) continue;
      const png = recolor(PNG.sync.read(readFileSync(target(source))), asset.derive.recolor);
      mkdirSync(dirname(target(asset)), { recursive: true });
      writeFileSync(target(asset), PNG.sync.write(png));
      console.log(`derived ${asset.id}`);
    }
    if (!trial) await exportForClient(selected);
  }
}

/** Where the client loads an asset from: its master under assets/art/, as WebP under the client's public assets. */
function clientPath(asset: AssetEntry): string {
  return join(root, asset.path.replace(/^assets\/art\//, "apps/client/public/assets/").replace(/\.png$/, ".webp"));
}

/**
 * Writes the WebP the client loads for every master that is newer than it. The masters stay lossless PNG, so
 * recoloring and refitting never compound compression artefacts; the client gets files a fraction of the size.
 */
async function exportForClient(assets: AssetEntry[]) {
  const stale = assets.filter((asset) => {
    const master = join(root, asset.path);
    const out = clientPath(asset);
    return existsSync(master) && !(existsSync(out) && statSync(out).mtimeMs >= statSync(master).mtimeMs);
  });
  const worker = async () => {
    for (let asset = stale.pop(); asset; asset = stale.pop()) {
      mkdirSync(dirname(clientPath(asset)), { recursive: true });
      await sharp(join(root, asset.path)).webp(WEBP).toFile(clientPath(asset));
    }
  };
  const count = stale.length;
  await Promise.all(Array.from({ length: 8 }, worker));
  if (count > 0) console.log(`exported ${count} WebP files for the client`);
}

/** Lossy colour, lossless edges: sprites keep clean outlines over the map. */
const WEBP = { quality: 86, alphaQuality: 100, effort: 6 } as const;

async function generateAll(missing: AssetEntry[], trial: boolean, target: (asset: AssetEntry) => string) {
  if (missing.length === 0) return;
  const provider = providers[providerName];
  if (!provider) throw new Error(`Unknown provider "${providerName}"; use ${Object.keys(providers).join(" or ")}.`);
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
    if (asset.referencePath) return readFileSync(join(root, asset.referencePath));
    if (asset.id === anchor.id || asset.reference === false) return null;
    const source = asset.referenceId ? manifest.assets.find((a) => a.id === asset.referenceId) : anchor;
    if (!source) throw new Error(`${asset.id} follows ${asset.referenceId}, which is not in the manifest`);
    if (!existsSync(target(source))) throw new Error(`${asset.id} follows ${source.id}; generate that first`);
    return readFileSync(target(source));
  };
  const generate = async (asset: AssetEntry) => {
    const reference = referenceOf(asset);
    const note = reference ? (asset.referenceNote ?? REFERENCE_NOTE) : "";
    const prompt = [manifest.style, asset.prompt, note].filter(Boolean).join("\n");
    const image = await provider(prompt, asset, reference);
    mkdirSync(dirname(target(asset)), { recursive: true });
    writeFileSync(target(asset), trial ? image : fitForClient(image, asset));
  };
  // The anchor alone first, when it is missing, since the rest may follow it; then a few at a time.
  const first = ordered[0]?.id === anchor.id ? ordered.slice(0, 1) : [];
  const queue = ordered.slice(first.length);
  let done = 0;
  const report = (asset: AssetEntry, error?: unknown) =>
    console.log(`[${++done}/${ordered.length}] ${asset.id} ${error ? `failed: ${String(error)}` : "ok"}`);
  for (const asset of first) {
    await generate(asset);
    report(asset);
  }
  const failed: string[] = [];
  const worker = async () => {
    for (let asset = queue.shift(); asset; asset = queue.shift()) {
      try {
        await generate(asset);
        report(asset);
      } catch (error) {
        failed.push(asset.id);
        report(asset, error);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (failed.length > 0) throw new Error(`Not generated: ${failed.join(", ")}; run again to retry.`);
}

/** Images generated at the same time. */
const CONCURRENCY = 4;

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
