export const TAB_LABEL_SIZE = 13;
// Widths of the displayed titles in the bundled Rustnuts Stencil at 13pt, rounded up.
const labelWidths: Record<string, number> = { Home: 39, Chats: 32, Rides: 39, Members: 63, Board: 42, Shop: 44, Me: 21 };

/** Null keeps the platform tab bar. Otherwise expose these shortcuts and the full Sections list. */
export function visibleTabNames(width: number, fontScale: number, names: string[], active: string): string[] | null {
  const textWidth = width / Math.max(1, fontScale);
  const longestLabel = Math.max(...names.map(name => labelWidths[name] ?? labelWidths.Members));
  // Each stock tab has 5pt horizontal padding per side, plus 2pt for pixel rounding.
  const tabWidth = Math.max(48, Math.ceil(longestLabel * Math.max(1, fontScale)) + 12);
  if (fontScale < 1.2 && width >= names.length * tabWidth) return null;
  if (textWidth < 304) return [active];
  const frequent = ['Home', 'Chats', 'Rides'].filter(name => names.includes(name));
  if (frequent.includes(active)) return frequent;
  return [...frequent.slice(0, 2), active];
}
