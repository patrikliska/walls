/**
 * Colors for the PixiJS map. The UI tokens are mirrored from `index.css` (`@theme`);
 * the ground and roof shades are placeholders until the art pass in M6.
 */
export const colors = {
  bg: 0xedefea,
  card: 0xf8f9f5,
  text: 0x18221d,
  textMuted: 0x55615a,
  border: 0xcfd3ca,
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

/** Placeholder colors of the regional map (SVG); the UI tokens come from CSS variables. */
export const regionColors = {
  ground: "#e4e8dc",
  site: "#9aa293",
  city: "#8a6a4f",
  tower: "#6e6a61",
} as const;
