/**
 * Colors for the PixiJS map. The UI tokens are mirrored from `index.css` (`@theme`);
 * the ground and roof shades are placeholders until the art pass in M6.
 */
export const colors = {
  bg: 0xe9d9b5,
  card: 0xf5ecd6,
  text: 0x2a1e14,
  textMuted: 0x6e5b45,
  border: 0xc9b088,
  own: 0xc23b22,
  shared: 0x2f4a6b,
  danger: 0x8c1d18,

  rural: 0xdde4cf,
  city: 0xe7e3d7,
  street: 0xcdc6b4,
  square: 0xd9d1bf,
  wall: 0x6e6a61,
  gate: 0x3e3a33,
  ridgeGold: 0xc9a227,
  /** Roofs of other houses alternate between these. */
  otherRoofs: [0x8a6a4f, 0x8e918b],
  /** Behind the map, beyond the forest drawn around it: deep forest green. */
  forest: 0x3f6b2c,
} as const;

/**
 * The map coloured by domains (M8): the own house keeps its red and the city its blue (from `colors`); NPC houses
 * are grey and other houses take these in turn, muted and none of them red or blue.
 */
export const domainColors = {
  npc: 0x8e918b,
  houses: [0xc9a227, 0x5b8c3a, 0x7a5c99, 0x3f8f8a, 0xd0782a, 0x8a6a4f, 0xb5607a, 0x8c8f3a],
} as const;

/** Placeholder colors of the regional map (SVG); the UI tokens come from CSS variables. */
export const regionColors = {
  ground: "#e4e8dc",
  site: "#9aa293",
  city: "#8a6a4f",
  tower: "#6e6a61",
  /** A city's outline while its walls are a wooden palisade (M8). */
  palisade: "#7a5530",
} as const;
