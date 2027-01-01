import type { MessageKey } from '../../../../shared/i18n';
import { DARK_THEME, LIGHT_THEME, SYSTEM_THEME, WASHI_THEME } from '../../../../shared/app-config';
import { THEME_LOOKS, type ThemeLook } from '../../../../shared/theme-look';
import type { ThemeMode } from '../../../../shared/theme-modes';

/**
 * The theme setting's choices (req-500): System -- follow the
 * operating system, the default -- Dark and Light. Both modes are token sets
 * in `src/styles.css` (`:root` is Dark, `:root[data-theme='light']` Light);
 * the editor look is token-driven, so a mode needs no CodeMirror theme of
 * its own.
 *
 * Washi (req-974) is a palette on the Light mode: its entry fixes
 * the mode and names the palette, whose tokens are the
 * `:root[data-palette='washi']` block.
 */
export interface ThemeCatalogEntry extends ThemeLook {
  /** Stored in `AppConfig.appearance.theme`. */
  id: string;
  /** The catalog key of the picker label. */
  labelKey: MessageKey;
}

const SYSTEM: ThemeCatalogEntry = { id: SYSTEM_THEME, labelKey: 'settings.appearance.theme_system', ...THEME_LOOKS[SYSTEM_THEME] };
const DARK: ThemeCatalogEntry = { id: DARK_THEME, labelKey: 'settings.appearance.theme_dark', ...THEME_LOOKS[DARK_THEME] };
const LIGHT: ThemeCatalogEntry = { id: LIGHT_THEME, labelKey: 'settings.appearance.theme_light', ...THEME_LOOKS[LIGHT_THEME] };
const WASHI: ThemeCatalogEntry = { id: WASHI_THEME, labelKey: 'settings.appearance.theme_washi', ...THEME_LOOKS[WASHI_THEME] };

export const THEME_CATALOG: readonly ThemeCatalogEntry[] = [SYSTEM, DARK, LIGHT, WASHI];

const BY_ID: ReadonlyMap<string, ThemeCatalogEntry> = new Map(
  THEME_CATALOG.map((entry) => [entry.id, entry]),
);

/**
 * The catalog entry for a stored theme id. Any other id -- an old `drey`,
 * `anthrazit`, `cyberpunk` or published theme -- falls back to System, so a
 * config from before req-500 needs no migration.
 */
export function resolveTheme(id: string): ThemeCatalogEntry {
  return BY_ID.get(id) ?? SYSTEM;
}

/** The mode an entry shows: its own, or the operating system's for System. */
export function resolveMode(entry: ThemeCatalogEntry, systemPrefersDark: boolean): ThemeMode {
  return entry.mode ?? (systemPrefersDark ? 'dark' : 'light');
}
