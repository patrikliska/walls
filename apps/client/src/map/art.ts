import { Assets, type Texture } from "pixi.js";

/**
 * Generated art for the city map (see assets/manifest.json). Anything missing stays undefined,
 * and the map draws its placeholder shape instead.
 */
export const GROUND_KINDS = ["grass", "lawn", "street", "road", "square"] as const;
export type GroundKind = (typeof GROUND_KINDS)[number];

/** Walls, gates and towers have this many levels. */
const LEVELS = [1, 2, 3, 4, 5] as const;

export interface MapArt {
  ground: Partial<Record<GroundKind, Texture>>;
  /** Seamless wall tiles by level, index 0 for level 1. */
  walls: (Texture | undefined)[];
  /** Gate sprites by level, index 0 for level 1. */
  gates: (Texture | undefined)[];
  /** Corner tower sprites by level, index 0 for level 1. */
  towers: (Texture | undefined)[];
}

export const NO_ART: MapArt = { ground: {}, walls: [], gates: [], towers: [] };

const base = `${import.meta.env.BASE_URL}assets/map/`;

/**
 * Ground textures repeat mirrored, so copies meet without a seam whatever their edges look like. Wall tiles
 * are made seamless by the asset pipeline and repeat as they are.
 */
async function load(name: string, repeat?: "mirror-repeat" | "repeat"): Promise<Texture | undefined> {
  try {
    // Mipmaps keep the art smooth when the map is zoomed out far below its size.
    const texture = await Assets.load<Texture>({ src: `${base}${name}.png`, data: { autoGenerateMipmaps: true } });
    if (repeat) texture.source.addressMode = repeat;
    return texture;
  } catch {
    return undefined;
  }
}

export async function loadMapArt(): Promise<MapArt> {
  const [ground, walls, gates, towers] = await Promise.all([
    Promise.all(GROUND_KINDS.map(async (kind) => [kind, await load(`ground-${kind}`, "mirror-repeat")] as const)),
    Promise.all(LEVELS.map((level) => load(`wall-${level}`, "repeat"))),
    Promise.all(LEVELS.map((level) => load(`gate-${level}`))),
    Promise.all(LEVELS.map((level) => load(`tower-${level}`))),
  ]);
  return {
    ground: Object.fromEntries(ground.filter(([, texture]) => texture)),
    walls,
    gates,
    towers,
  };
}

/** The texture for a level, or the highest one below it that exists. */
export function forLevel(textures: readonly (Texture | undefined)[], level: number): Texture | undefined {
  for (let i = Math.min(level, textures.length) - 1; i >= 0; i--) if (textures[i]) return textures[i];
  return undefined;
}
