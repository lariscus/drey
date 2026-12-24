/**
 * The terminal's colours from the design tokens (req-601b):
 * background `--surface-content`, foreground `--text-2`, cursor `--accent`
 * with the content surface as its ink, the selection the accent at low
 * alpha, and the sixteen ANSI colours `--term-ansi-0` … `--term-ansi-15`.
 * Pure: `read` resolves a token (the seam passes `getComputedStyle`), so a
 * spec can map a fixed token table.
 */

/** xterm.js's `ITheme`, the fields this mapping fills. */
export interface TerminalThemeColours {
  readonly background: string;
  readonly foreground: string;
  readonly cursor: string;
  readonly cursorAccent: string;
  readonly selectionBackground: string;
  readonly selectionInactiveBackground: string;
  readonly scrollbarSliderBackground: string;
  readonly scrollbarSliderHoverBackground: string;
  readonly scrollbarSliderActiveBackground: string;
  readonly black: string;
  readonly red: string;
  readonly green: string;
  readonly yellow: string;
  readonly blue: string;
  readonly magenta: string;
  readonly cyan: string;
  readonly white: string;
  readonly brightBlack: string;
  readonly brightRed: string;
  readonly brightGreen: string;
  readonly brightYellow: string;
  readonly brightBlue: string;
  readonly brightMagenta: string;
  readonly brightCyan: string;
  readonly brightWhite: string;
}

/** The ANSI slots in index order: `--term-ansi-<i>` fills `ANSI_SLOTS[i]`. */
export const ANSI_SLOTS = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
] as const;

/** The selection's alpha over the accent, per mode (the boards: .28 Dark, .18 Light). */
export const SELECTION_ALPHA = { dark: 0.28, light: 0.18 } as const;

/** The overlay scrollbar's thumb over `--text-primary`, as the app's `--scroll-thumb` / `-hover` (req-415). */
export const SCROLL_THUMB_ALPHA = { rest: 0.22, hover: 0.38 } as const;

/** `#rrggbb` (or `#rgb`) and an alpha as `rgba(…)`; anything else comes back unchanged. */
export function withAlpha(colour: string, alpha: number): string {
  const value = colour.trim();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(value);
  const hex = short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : value;
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!long) {
    return value;
  }
  const [r, g, b] = [long[1]!, long[2]!, long[3]!].map((part) => parseInt(part, 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** What marks the hits of a search, in the shape xterm.js's search takes. Backgrounds must be `#rrggbb`. */
export interface TerminalSearchColours {
  readonly matchBackground: string;
  readonly matchOverviewRuler: string;
  readonly activeMatchBackground: string;
  readonly activeMatchBorder: string;
  readonly activeMatchColorOverviewRuler: string;
}

const channels = (colour: string): number[] | null =>
  /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour)?.slice(1).map((part) => parseInt(part, 16)) ?? null;

/** `share` of the colour `a` over `b`, both `#rrggbb`; `a` itself when one of them is not. */
function mixed(a: string, b: string, share: number): string {
  const over = channels(a);
  const under = channels(b);
  if (over === null || under === null) {
    return a;
  }
  return `#${over.map((value, i) => Math.round(value * share + under[i]! * (1 - share)).toString(16).padStart(2, '0')).join('')}`;
}

/** Every hit in a light amber, the current one stronger and framed, so it does not rest on colour alone. */
export function terminalSearchColours(read: (token: string) => string): TerminalSearchColours {
  const token = (name: string): string => read(name).trim();
  const mark = token('--warning-mark');
  const page = token('--surface-content');
  return {
    matchBackground: mixed(mark, page, 0.3),
    matchOverviewRuler: mark,
    activeMatchBackground: mixed(mark, page, 0.6),
    activeMatchBorder: token('--text-primary'),
    activeMatchColorOverviewRuler: mark,
  };
}

export function terminalTheme(read: (token: string) => string, mode: 'dark' | 'light'): TerminalThemeColours {
  const token = (name: string): string => read(name).trim();
  const background = token('--surface-content');
  const accent = token('--accent');
  const ink = token('--text-primary');
  const ansi = Object.fromEntries(ANSI_SLOTS.map((slot, index) => [slot, token(`--term-ansi-${index}`)])) as Record<
    (typeof ANSI_SLOTS)[number],
    string
  >;
  return {
    background,
    foreground: token('--text-2'),
    cursor: accent,
    cursorAccent: background,
    selectionBackground: withAlpha(accent, SELECTION_ALPHA[mode]),
    selectionInactiveBackground: withAlpha(accent, SELECTION_ALPHA[mode] / 2),
    scrollbarSliderBackground: withAlpha(ink, SCROLL_THUMB_ALPHA.rest),
    scrollbarSliderHoverBackground: withAlpha(ink, SCROLL_THUMB_ALPHA.hover),
    scrollbarSliderActiveBackground: withAlpha(ink, SCROLL_THUMB_ALPHA.hover),
    ...ansi,
  };
}
