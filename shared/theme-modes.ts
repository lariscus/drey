/**
 * The two modes Drey ships (req-500): Dark and Light. Pure colour
 * maths both sides share -- the renderer fits the highlight colour to the
 * active mode with it, and `shared/theme-contrast.spec.ts` holds every
 * accent preset to it.
 */

export type ThemeMode = 'dark' | 'light';

export const THEME_MODES: readonly ThemeMode[] = ['dark', 'light'];

/** Each mode's own accent: what the `'theme'` highlight colour resolves to. */
export const MODE_ACCENT: Readonly<Record<ThemeMode, string>> = {
  dark: '#6eaff7',
  light: '#0064b5',
};

/**
 * The surfaces an accent is fitted against, per mode: the label drawn on a
 * filled accent (`--on-accent`) and the content surface (`--bg-editor`).
 * Kept in step with `src/styles.css`; the contrast guard checks they match.
 */
export const MODE_ACCENT_SURFACES: Readonly<Record<ThemeMode, { readonly label: string; readonly content: string }>> = {
  dark: { label: '#121315', content: '#0f1012' },
  light: { label: '#ffffff', content: '#fbfbfa' },
};

/**
 * What a window of Drey shows before its page is drawn: the content surface of the default mode, Dark.
 * `public/splash.html` cannot import it and states the same value (`first-window-color.spec.ts`).
 */
export const FIRST_WINDOW_BACKGROUND = MODE_ACCENT_SURFACES.dark.content;

/**
 * A palette (req-974): a further token set that sits on one of the
 * two modes and restates its colours. `<html data-theme>` keeps the mode, so
 * everything that reads the mode -- the terminal seam, the model viewer,
 * Mission Control -- needs no word about a palette; `<html data-palette>`
 * names the palette for `src/styles.css`.
 */
export type ThemePalette = 'washi';

export const THEME_PALETTES: readonly ThemePalette[] = ['washi'];

/** The mode a palette sits on. */
export const PALETTE_MODE: Readonly<Record<ThemePalette, ThemeMode>> = { washi: 'light' };

/** Each palette's own accent, as `MODE_ACCENT`. Washi: ai-iro, the indigo of dyed cloth. */
export const PALETTE_ACCENT: Readonly<Record<ThemePalette, string>> = { washi: '#165e83' };

/** The surfaces an accent is fitted against on a palette, as `MODE_ACCENT_SURFACES`. */
export const PALETTE_ACCENT_SURFACES: Readonly<Record<ThemePalette, AccentSurfaces>> = {
  washi: { label: '#fffffc', content: '#faf9f6' },
};

export interface AccentSurfaces {
  readonly label: string;
  readonly content: string;
}

/** The accent a look resolves `'theme'` to: the palette's, else the mode's. */
export function themeAccent(mode: ThemeMode, palette: ThemePalette | null): string {
  return palette ? PALETTE_ACCENT[palette] : MODE_ACCENT[mode];
}

/** The surfaces an accent is fitted against: the palette's, else the mode's. */
export function accentSurfaces(mode: ThemeMode, palette: ThemePalette | null): AccentSurfaces {
  return palette ? PALETTE_ACCENT_SURFACES[palette] : MODE_ACCENT_SURFACES[mode];
}

const HEX_RE = /^#[0-9a-f]{6}$/i;

function channels(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex(rgb: readonly number[]): string {
  return `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

/** WCAG 2.x relative luminance of a `#rrggbb` colour. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio of two `#rrggbb` colours, 1..21. */
export function contrastRatio(a: string, b: string): number {
  const x = relativeLuminance(a);
  const y = relativeLuminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** `color-mix(in srgb, a (1 - t), b t)` for two opaque `#rrggbb` colours. */
export function mixHex(a: string, b: string, t: number): string {
  const x = channels(a);
  const y = channels(b);
  return toHex(x.map((v, i) => v * (1 - t) + y[i]! * t));
}

/**
 * Fits a highlight colour to a mode: the colour itself when its label reads
 * at 4.5:1 on it and it stands at 3:1 on the content surface (WCAG 1.4.11),
 * else the nearest step toward black (Light) or white (Dark) that does. A
 * preset or custom pick stays recognisably itself; only its lightness moves.
 */
export function accentForMode(hex: string, mode: ThemeMode, palette: ThemePalette | null = null): string {
  if (!HEX_RE.test(hex)) {
    return themeAccent(mode, palette);
  }
  const { label, content } = accentSurfaces(mode, palette);
  const toward = mode === 'light' ? '#000000' : '#ffffff';
  for (let step = 0; step <= 50; step++) {
    const candidate = mixHex(hex.toLowerCase(), toward, step / 50);
    if (contrastRatio(candidate, label) >= 4.5 && contrastRatio(candidate, content) >= 3) {
      return candidate;
    }
  }
  return themeAccent(mode, palette);
}
