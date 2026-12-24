import { DARK_THEME, LIGHT_THEME, resolveAccentHex, SYSTEM_THEME, WASHI_THEME } from './app-config';
import { accentForMode, PALETTE_MODE, themeAccent, type ThemeMode, type ThemePalette } from './theme-modes';

/** What a stored theme draws: its fixed mode, or null to follow the operating system, and the palette on top of it. */
export interface ThemeLook {
  readonly mode: ThemeMode | null;
  readonly palette: ThemePalette | null;
}

/** The look of each theme id in `AppConfig.appearance.theme`; the names the picker shows are the window's. */
export const THEME_LOOKS = {
  [SYSTEM_THEME]: { mode: null, palette: null },
  [DARK_THEME]: { mode: 'dark', palette: null },
  [LIGHT_THEME]: { mode: 'light', palette: null },
  [WASHI_THEME]: { mode: PALETTE_MODE.washi, palette: 'washi' },
} as const satisfies Record<string, ThemeLook>;

/** The colours of the appearance settings, for a window that is not the main one. An unknown theme is System. */
export function appearanceLook(
  appearance: { readonly theme: string; readonly accent: string },
  systemPrefersDark: boolean,
): { readonly mode: ThemeMode; readonly palette: ThemePalette | null; readonly accent: string } {
  const look: ThemeLook = (THEME_LOOKS as Record<string, ThemeLook>)[appearance.theme] ?? THEME_LOOKS[SYSTEM_THEME];
  const mode = look.mode ?? (systemPrefersDark ? 'dark' : 'light');
  const hex = resolveAccentHex(appearance.accent, themeAccent(mode, look.palette));
  return { mode, palette: look.palette, accent: accentForMode(hex, mode, look.palette) };
}
