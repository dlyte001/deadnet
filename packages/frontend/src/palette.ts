/** Approved DEADNET command-centre palette (Requirements 13.x). */
export const PALETTE = {
  background: "#0B0F14",
  surface: "#151C26",
  primary: "#FF7849",
  emergency: "#EF4444",
  connected: "#22C55E",
} as const;

export type PaletteColor = keyof typeof PALETTE;
