import type { BuildingType, SharedBuildingType } from "@hradby/rules";

/**
 * How each building looks on the isometric map: placeholder shapes until the art pass in M6.
 * Heights are in map units (one unit is half a cell's width on screen). Purely visual.
 */
export interface BuildingShape {
  kind: "house" | "flat" | "field" | "pile";
  /** Wall height at level 1. */
  height: number;
  /** Roof height above the walls (houses only). */
  roof: number;
  /** Space left around the footprint at level 1, 0..0.5. */
  inset: number;
  /** Plaster or material of the walls. */
  walls: number;
  /** Extra feature drawn on top. */
  feature?: "chimney" | "wheel" | "logs" | "entrance" | "tower" | "awning";
}

export const SHAPES: Record<BuildingType | SharedBuildingType, BuildingShape> = {
  town_hall: { kind: "house", height: 0.8, roof: 0.45, inset: 0.1, walls: 0xefe6d2, feature: "tower" },
  granary: { kind: "house", height: 0.7, roof: 0.4, inset: 0.08, walls: 0xd9c9a3 },
  market: { kind: "flat", height: 0.2, roof: 0, inset: 0.08, walls: 0xcbb994, feature: "awning" },
  barracks: { kind: "house", height: 0.55, roof: 0.3, inset: 0.06, walls: 0xbcae96 },
  home: { kind: "house", height: 0.45, roof: 0.35, inset: 0.22, walls: 0xe9dcc3 },
  mill: { kind: "house", height: 0.75, roof: 0.4, inset: 0.24, walls: 0xe4d6b8, feature: "wheel" },
  bakery: { kind: "house", height: 0.5, roof: 0.35, inset: 0.2, walls: 0xeadfc8, feature: "chimney" },
  smelter: { kind: "house", height: 0.55, roof: 0.3, inset: 0.18, walls: 0xb9ab95, feature: "chimney" },
  armory: { kind: "house", height: 0.6, roof: 0.35, inset: 0.16, walls: 0xc9bca5 },
  warehouse: { kind: "house", height: 0.5, roof: 0.3, inset: 0.1, walls: 0xd8c7a6 },
  field: { kind: "field", height: 0, roof: 0, inset: 0.06, walls: 0xd9c46a },
  sawmill: { kind: "flat", height: 0.3, roof: 0, inset: 0.18, walls: 0xa8865c, feature: "logs" },
  quarry: { kind: "pile", height: 0.25, roof: 0, inset: 0.14, walls: 0xa7a39a },
  mine: { kind: "flat", height: 0.25, roof: 0, inset: 0.2, walls: 0x7d7468, feature: "entrance" },
};

/** Each level above the first adds this share of the level-1 height. */
export const LEVEL_GROWTH = 0.3;
/** Each level above the first widens the footprint by this much (smaller inset). */
export const LEVEL_SPREAD = 0.03;
/** Never let a building fill its plot completely. */
export const MIN_INSET = 0.06;

export const WALL_HEIGHT = 0.8;
export const GATE_HEIGHT = 1.15;
/** Walls and gates grow this much per level above the first. */
export const FORTIFICATION_GROWTH = 0.18;
/** One copy of a ground texture covers this many cells each way. */
export const GROUND_TEXTURE_CELLS = { grass: 4, lawn: 4, street: 1.5, road: 3, square: 2 } as const;
/**
 * The seamless wall tile, repeated along every run of wall. `height`: the whole image in map units at level 1,
 * growing by `growth` per level. `stretch`: drawn this much taller than wide, to stand as tall as the wall stubs
 * painted on the gates. `pad`: transparent rows the asset pipeline leaves below the foot. `front`: the painted
 * front face stands this many cells out from the middle of its cells. `overhang`: runs reach this far under
 * the towers and gates at their ends, so no cut end shows. Tuned by eye against the generated images.
 */
export const WALL_TILE = { height: 2, growth: 0.06, stretch: 1.35, pad: 2, front: 0.2, overhang: 0.45 };
/**
 * Gate and tower sprites: screen width in cell widths, and the point of the image (as a share of its height
 * from the top) that stands on the middle of its cells. Tuned by eye against the generated images.
 */
export const GATE_SPRITE = { width: 1.9, groundY: 0.77 };
export const TOWER_SPRITE = { width: 0.95, groundY: 0.9 };
/** Towers grow this much wider per wall level above the first. */
export const TOWER_GROWTH = 0.06;

/** Tallest object on the map, for fitting the view. */
export const MAX_HEIGHT = 3;

export function shapeAt(type: BuildingType | SharedBuildingType, level: number) {
  const shape = SHAPES[type];
  const extra = Math.max(0, level - 1);
  return {
    ...shape,
    height: shape.height * (1 + LEVEL_GROWTH * extra),
    roof: shape.roof * (1 + (LEVEL_GROWTH / 2) * extra),
    inset: Math.max(MIN_INSET, shape.inset - LEVEL_SPREAD * extra),
  };
}

/** Darker or lighter version of a color, for shading faces. */
export function shade(color: number, factor: number): number {
  const channel = (shift: number) => Math.min(255, Math.max(0, Math.round(((color >> shift) & 0xff) * factor)));
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}
