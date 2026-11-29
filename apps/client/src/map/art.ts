import { Assets, type Texture } from "pixi.js";
import { gateFeet, type GateFeet } from "./measure.ts";
import { DECOR_KINDS, type DecorKind } from "./scenery.ts";

/**
 * Generated art for the city map (see assets/manifest.json). Anything missing stays undefined,
 * and the map draws its placeholder shape instead.
 */
export const GROUND_KINDS = ["grass", "lawn", "street", "road", "square", "moat", "bridge"] as const;
export type GroundKind = (typeof GROUND_KINDS)[number];

/**
 * The art of each fortification level (M8): level 1 is the wooden palisade, levels 2 to 5 stone, drawn with the
 * stone art of the same number (the plainest stone, art level 1, is no longer used).
 */
const LEVEL_ART = ["palisade", "2", "3", "4", "5"] as const;

/** Roof colors of the building sprites: own red, other houses brown or grey, shared blue with a gold ridge. */
export type RoofVariant = "own" | "brown" | "grey" | "shared";

export interface GateArt {
  texture: Texture;
  feet: GateFeet;
}

export interface MapArt {
  ground: Partial<Record<GroundKind, Texture>>;
  /** Seamless wall tiles by level, index 0 for level 1. */
  walls: (Texture | undefined)[];
  /** Gate sprites by level, index 0 for level 1, with where their towers stand in the image. */
  gates: (GateArt | undefined)[];
  /** Corner tower sprites by level, index 0 for level 1. */
  towers: (Texture | undefined)[];
  decor: Partial<Record<DecorKind, Texture>>;
  /** Building sprites, loaded when first asked for. */
  buildings: BuildingArt;
}

/**
 * Building sprites by type, level and roof. There are up to 180 of them, so each loads when the map first
 * needs it; `onLoad` then asks for a redraw. Until then, and when a file is missing, the map falls back to a
 * lower level, then to the red roof, then to the placeholder shape.
 */
export class BuildingArt {
  private readonly textures = new Map<string, Texture | null | "loading">();
  private pending = 0;

  constructor(private readonly onLoad: () => void = () => {}) {}

  get(type: string, level: number, roof: RoofVariant): Texture | undefined {
    const roofs: RoofVariant[] = roof === "own" || roof === "shared" ? [roof] : [roof, "own"];
    for (const variant of roofs) {
      for (let l = level; l >= 1; l--) {
        const texture = this.request(`${type}-${l}-${variant}`);
        if (texture) return texture;
        // Wait for the exact sprite rather than showing a lower level for a moment.
        if (texture === undefined) return undefined;
      }
    }
    return undefined;
  }

  /** The texture, null when the file does not exist, undefined while it loads. */
  private request(id: string): Texture | null | undefined {
    const known = this.textures.get(id);
    if (known !== undefined) return known === "loading" ? undefined : known;
    this.pending++;
    this.textures.set(id, "loading");
    void load(`../buildings/${id}`).then((texture) => {
      this.textures.set(id, texture ?? null);
      this.pending--;
      if (texture || this.pending === 0) this.onLoad();
    });
    return undefined;
  }
}

export const NO_ART: MapArt = {
  ground: {},
  walls: [],
  gates: [],
  towers: [],
  decor: {},
  buildings: new BuildingArt(),
};

const base = `${import.meta.env.BASE_URL}assets/map/`;

/**
 * Ground textures repeat mirrored, so copies meet without a seam whatever their edges look like. Wall tiles
 * are made seamless by the asset pipeline and repeat as they are.
 */
async function load(name: string, repeat?: "mirror-repeat" | "repeat"): Promise<Texture | undefined> {
  try {
    // Mipmaps keep the art smooth when the map is zoomed out far below its size.
    const texture = await Assets.load<Texture>({ src: `${base}${name}.webp`, data: { autoGenerateMipmaps: true } });
    if (repeat) texture.source.addressMode = repeat;
    return texture;
  } catch {
    return undefined;
  }
}

export async function loadMapArt(onBuildingLoad: () => void): Promise<MapArt> {
  const [ground, walls, gates, towers, decor] = await Promise.all([
    Promise.all(GROUND_KINDS.map(async (kind) => [kind, await load(`ground-${kind}`, "mirror-repeat")] as const)),
    Promise.all(LEVEL_ART.map((level) => load(`wall-${level}`, "repeat"))),
    Promise.all(LEVEL_ART.map(async (level) => withFeet(await load(`gate-${level}`)))),
    Promise.all(LEVEL_ART.map((level) => load(`tower-${level}`))),
    Promise.all(DECOR_KINDS.map(async (kind) => [kind, await load(`decor-${kind}`)] as const)),
  ]);
  return {
    ground: Object.fromEntries(ground.filter(([, texture]) => texture)),
    walls,
    gates,
    towers,
    decor: Object.fromEntries(decor.filter(([, texture]) => texture)),
    buildings: new BuildingArt(onBuildingLoad),
  };
}

/** A gate texture with its tower feet measured from its pixels. */
function withFeet(texture: Texture | undefined): GateArt | undefined {
  if (!texture) return undefined;
  const { width, height } = texture.source;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return undefined;
  ctx.drawImage(texture.source.resource as CanvasImageSource, 0, 0);
  return { texture, feet: gateFeet(ctx.getImageData(0, 0, width, height).data, width, height) };
}

/** The art for a level, or the highest one below it that exists. */
export function forLevel<T>(textures: readonly (T | undefined)[], level: number): T | undefined {
  for (let i = Math.min(level, textures.length) - 1; i >= 0; i--) if (textures[i]) return textures[i];
  return undefined;
}
