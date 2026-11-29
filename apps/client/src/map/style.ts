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
/** Forest around the map, this many cells deep, so the map never ends in an empty background. */
export const FOREST_BELT = 14;
/**
 * The moat runs along the outside of the walls, from `inner` to `outer` cells beyond the wall's middle line, so a
 * strip of grass stays between the foot of the wall and the water. Of the painted moat image only `band` (shares
 * of its height: the stone banks and the water between) is used; one copy runs `cells` cells along the wall.
 * The bridge before each gate is `bridge` cells wide.
 */
export const MOAT = {
  inner: 0.44,
  outer: 1.0,
  band: [0.235, 0.715] as const,
  cells: 3,
  tint: 0xeef1e2,
};
/** The moat is dug once the walls reach this level (M8: a palisade at 1, the first stone at 2, the moat with 3). */
export const MOAT_FROM = 3;
/** Buildings and decor on the plots just outside the walls move this far away from the moat and shrink to `scale`. */
export const MOAT_CLEARANCE = { push: 0.3, scale: 0.75 };
/**
 * The bridge before each gate, in cells: `half` its half width along the wall, from `from` beyond the wall's
 * middle line (under the gate's front) to `beyond` past the moat, on the middle of the road.
 */
export const BRIDGE = { half: 0.42, from: 0.1, beyond: 0.16 };
/**
 * Building sprites grow with their level: from a cottage `small` cells wide at level 1, with a yard all round it,
 * to `full` cells at the top level, which fills the plot. An image is drawn as wide as the square it stands on
 * (an isometric square of side s is s cells wide on screen), so the width is also the side of its footprint.
 * The footprint is centred on the plot, moved `back` cells towards the plot's far corner so more of the yard
 * shows in front. Shared city buildings stand `shared` times bigger, as the town's landmarks, but never wider
 * than `max`. A building site is `site` cells wide.
 */
export const BUILDING_SPRITE = { small: 0.5, full: 0.88, back: 0.03, shared: 1.12, max: 1, site: 0.6 };

/** A building sprite's width in cells (also the side of its footprint) at `level` of `maxLevel`. */
export function buildingWidth(level: number, maxLevel: number, shared = false): number {
  const t = maxLevel > 1 ? (Math.min(Math.max(level, 1), maxLevel) - 1) / (maxLevel - 1) : 1;
  const width = BUILDING_SPRITE.small + (BUILDING_SPRITE.full - BUILDING_SPRITE.small) * t;
  return shared ? Math.min(BUILDING_SPRITE.max, width * BUILDING_SPRITE.shared) : width;
}

/**
 * The front corner of a footprint `width` cells wide centred on a plot, as an offset in cells from the plot's
 * back corner along both axes: where the bottom of the image stands.
 */
export function buildingFoot(width: number): number {
  // Moved back only as far as the footprint stays on the plot.
  return Math.min(1, Math.max(width, 0.5 - BUILDING_SPRITE.back + width / 2));
}

/**
 * The yard under a building: a soft patch of trodden earth on its plot, `size` of a cell across. Buildings up to
 * level `gardenUpTo` also get a bush or flowers in the yard's side corners, where the building leaves room.
 */
export const BUILDING_YARD = { size: 1.0, color: 0xb59a68, alpha: 0.55, gardenUpTo: 3 };
/**
 * Estates (M8): neighbouring plots of one house share one yard of trodden earth (`yard`) and one banner with the
 * house's arms (`banner`: a pole `pole` map units tall standing `inset` cells inside the front corner of the
 * estate's front plot, a cloth `width` units wide and `cloth` tall with a pointed tail `tail` of its height).
 */
export const ESTATE_LOOK = {
  yard: 0xb59a68,
  yardAlpha: 0.55,
  banner: { pole: 1.05, width: 0.34, cloth: 0.4, tail: 0.3, inset: 0.12 },
};
/** Scenery sprites: width in cell widths at scale 1; trees about as big as a house, as in the concept art. */
export const DECOR_WIDTH: Record<string, number> = {
  tree: 0.95,
  pine: 0.72,
  bush: 0.3,
  rock: 0.28,
  flowers: 0.2,
  construction: 0.8,
  fountain: 1.05,
  stall: 0.5,
  lamp: 0.16,
};
/** Soft shadow under standing sprites, as a share of their width, pushed away from the light (upper left). */
export const CONTACT_SHADOW = { width: 0.95, height: 0.45, alpha: 0.42, shift: 0.08 };
/** Darker and lighter soft patches over the meadow, so it is not one flat color: per this many cells, one. */
export const MEADOW_PATCHES = { every: 3, size: 3.2, alpha: 0.16, dark: 0x2f5a1a, light: 0xf2e6a0 };
/** All ground art is multiplied by this, to calm the painted greens towards the concept art's softer olive. */
export const GROUND_TINT = 0xd6dbbd;
/** Roads leading away from the map are this many cells wide, narrower than the streets. */
export const ROAD_WIDTH = 1.2;
/**
 * The seamless wall tile, repeated along every run of wall. `height`: the whole image in map units at level 1,
 * growing by `growth` per level. `stretch`: drawn this much taller than wide, to stand as tall as the wall stubs
 * painted on the gates. `pad`: transparent rows the asset pipeline leaves below the foot. `front`: the painted
 * front face stands this many cells out from the middle of its cells. `overhang`: runs reach this far under
 * the towers and gates at their ends, so no cut end shows. Tuned by eye against the generated images.
 */
export const WALL_TILE = { height: 1.45, growth: 0.06, stretch: 1.35, pad: 2, front: 0.12, overhang: 0.45, intoGate: 0.45 };
/** The palisade (fortification level 1, M8) repeats its own tile at this height instead, as tall as its gate's logs. */
export const PALISADE_TILE = { height: 0.78, stretch: 1.1 };
/**
 * Gatehouses: the fronts of their two towers span `span` cells along the wall, centred on the road, and stand
 * `front` cells beyond the wall's middle line, in front of the wall's face. Where exactly the towers stand in
 * each image is measured from its pixels (see GateFeet), so these two numbers are all there is to tune.
 */
export const GATE_SPRITE = { span: 2.5, front: 0.4 };
/**
 * Corner towers: screen width in cell widths, and the point of the image (as a share of its height from the top)
 * that stands on the middle of their cell. Tuned by eye against the generated images.
 */
export const TOWER_SPRITE = { width: 1.3, groundY: 0.9 };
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

/**
 * City blocks (M9): the lanes between blocks are paved strips `width` cells wide, `tint` multiplying the street
 * texture so they read lighter and quieter than the streets.
 */
export const LANE = { width: 0.5, tint: 0xf2eedf };
