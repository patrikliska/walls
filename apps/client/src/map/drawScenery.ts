import type { CityView } from "@hradby/shared";
import { Container, Graphics, Matrix, Sprite, Texture } from "pixi.js";
import { colors } from "../theme.ts";
import type { MapArt } from "./art.ts";
import { area, depth, groundTexture, toScreen, type Footprint } from "./iso.ts";
import { forest, hash, type Decor } from "./scenery.ts";
import {
  CONTACT_SHADOW,
  DECOR_WIDTH,
  FOREST_BELT,
  GROUND_TEXTURE_CELLS,
  GROUND_TINT,
  MEADOW_PATCHES,
  ROAD_WIDTH,
} from "./style.ts";

/** Soft round blobs, drawn once and stretched: a dark one for shadows, a white one to tint. */
const blobs = new Map<string, Texture>();
function blobTexture(rgb: string): Texture {
  const cached = blobs.get(rgb);
  if (cached) return cached;
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, `rgba(${rgb},1)`);
    gradient.addColorStop(0.5, `rgba(${rgb},0.6)`);
    gradient.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = Texture.from(canvas);
  blobs.set(rgb, texture);
  return texture;
}
const shadowTexture = () => blobTexture("20,30,10");

/** A soft patch of `color` on the ground, centered on screen point (x, y). */
export function softPatch(x: number, y: number, width: number, height: number, color: number, alpha: number): Sprite {
  const s = new Sprite(blobTexture("255,255,255"));
  s.anchor.set(0.5);
  s.width = width;
  s.height = height;
  s.position.set(x, y);
  s.tint = color;
  s.alpha = alpha;
  s.eventMode = "none";
  return s;
}

/** A soft shadow on the ground at screen point (x, y) under something `width` pixels wide. */
export function contactShadow(x: number, y: number, width: number, strength = 1): Sprite {
  const s = new Sprite(shadowTexture());
  s.anchor.set(0.5);
  s.width = width * CONTACT_SHADOW.width;
  s.height = width * CONTACT_SHADOW.height;
  s.position.set(x + width * CONTACT_SHADOW.shift, y);
  s.alpha = CONTACT_SHADOW.alpha * strength;
  s.eventMode = "none";
  return s;
}

/** The width of a kind of scenery in cell widths. */
function decorWidth(kind: string): number {
  return DECOR_WIDTH[kind.split("-")[0] ?? ""] ?? 0.3;
}

/** A piece of scenery standing on its grid point, with its shadow added to `shadows`. */
export function decorSprite(art: MapArt, decor: Decor, shadows: Container | null): Sprite | null {
  const texture = art.decor[decor.kind];
  if (!texture) return null;
  const width = decorWidth(decor.kind) * decor.scale * 64;
  const sprite = new Sprite(texture);
  const scale = width / texture.width;
  // The foot of a trimmed sprite is near the bottom middle of the image.
  sprite.anchor.set(0.5, 0.94);
  sprite.scale.set(decor.flip ? -scale : scale, scale);
  const at = toScreen(decor.x, decor.y);
  sprite.position.set(at.x, at.y);
  sprite.zIndex = depth(decor.x - 0.5, decor.y - 0.5) + 0.5;
  sprite.eventMode = "none";
  shadows?.addChild(contactShadow(at.x, at.y, width * 0.8));
  return sprite;
}

export interface Scenery {
  /** Meadow and roads around the map, under the map's own ground. */
  ground: Graphics;
  /** Soft light and dark patches over all the meadow, the map's included. */
  patches: Container;
  /** Shadows and trees behind the map's far edges: above its ground, under its buildings. */
  back: Container;
  /** Trees before the map's near edges, over everything on the map. */
  front: Container;
}

/**
 * The land around the city: meadow with the roads running on, and a forest that thickens away from the map.
 * It never changes for a city, so the map view draws it once and keeps it between redraws.
 */
export function drawScenery(layout: CityView["layout"], art: MapArt): Scenery {
  const { size } = layout;
  const ground = new Graphics();
  const back = new Container();
  const front = new Container();
  back.sortableChildren = true;
  front.sortableChildren = true;
  const shadowsBack = new Container();
  const shadowsFront = new Container();
  shadowsBack.zIndex = -1e6;
  shadowsFront.zIndex = -1e6;
  back.addChild(shadowsBack);
  front.addChild(shadowsFront);

  const outer: Footprint = { x0: -FOREST_BELT, y0: -FOREST_BELT, x1: size + FOREST_BELT, y1: size + FOREST_BELT };
  const paint = (f: Footprint, kind: "grass" | "road", fallback: number) => {
    const texture = art.ground[kind];
    if (!texture) {
      ground.poly(area(f)).fill(fallback);
      return;
    }
    ground.poly(area(f)).fill({
      texture,
      matrix: toMatrix(groundTexture(texture.width, GROUND_TEXTURE_CELLS[kind])),
      textureSpace: "global",
      color: GROUND_TINT,
    });
  };
  paint(outer, "grass", colors.rural);
  // The streets run on out of the map as narrower roads, the forest leaves them clear.
  const inMap = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size;
  for (const s of layout.streets) {
    const along = s.w > s.h;
    const mid = along ? s.y + s.h / 2 : s.x + s.w / 2;
    const [a, b] = [mid - ROAD_WIDTH / 2, mid + ROAD_WIDTH / 2];
    for (const [from, to] of [
      [along ? outer.x0 : outer.y0, 0],
      [size, along ? outer.x1 : outer.y1],
    ] as const) {
      paint(along ? { x0: from, y0: a, x1: to, y1: b } : { x0: a, y0: from, x1: b, y1: to }, "road", colors.street);
    }
  }

  const patches = new Container();
  const onStreet = (x: number, y: number) =>
    layout.streets.some((s) => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h);
  const { every, size: patchSize, alpha, dark, light } = MEADOW_PATCHES;
  for (let y = outer.y0; y < outer.y1; y += every) {
    for (let x = outer.x0; x < outer.x1; x += every) {
      const px = x + every * hash(x, y, 301);
      const py = y + every * hash(x, y, 302);
      if (onStreet(Math.floor(px), Math.floor(py))) continue;
      const sq = layout.square;
      if (inMap(px, py) && px >= sq.x && py >= sq.y && px < sq.x + sq.w && py < sq.y + sq.h) continue;
      const at = toScreen(px, py);
      const w = patchSize * (0.6 + 0.8 * hash(x, y, 303)) * 64;
      patches.addChild(softPatch(at.x, at.y, w, w / 2, hash(x, y, 304) < 0.55 ? dark : light, alpha));
    }
  }
  // A cell is on the road when any of it lies within the road and a little margin either side.
  const onRoad = (x: number, y: number) =>
    layout.streets.some((s) => {
      const along = s.w > s.h;
      const mid = along ? s.y + s.h / 2 : s.x + s.w / 2;
      const cell = along ? y + 0.5 : x + 0.5;
      return Math.abs(cell - mid) < ROAD_WIDTH / 2 + 0.7;
    });

  for (const tree of forest(size, FOREST_BELT, onRoad)) {
    // Trees at the far edges stand behind the map, the rest in front of it.
    const behind = (tree.x < 0 || tree.y < 0) && tree.x < size && tree.y < size;
    const sprite = decorSprite(art, tree, behind ? shadowsBack : shadowsFront);
    if (sprite) (behind ? back : front).addChild(sprite);
  }
  return { ground, patches, back, front };
}

function toMatrix(t: { a: number; b: number; c: number; d: number; tx: number; ty: number }): Matrix {
  return new Matrix(t.a, t.b, t.c, t.d, t.tx, t.ty);
}
