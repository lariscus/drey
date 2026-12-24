/**
 * Which app mark goes with a theme (req-42). Main reads this for the
 * window / taskbar icon, the renderer for the titlebar and About mark --
 * one table, so the two can never show different marks.
 *
 * Since req-500 (two modes, Dark and Light) no theme has a mark of its own:
 * every theme id resolves to the default. The table stays so a future mark
 * is one entry here plus its source art (`scripts/make-icon.mjs`).
 *
 * The exe, the installer and the shortcuts keep the default mark: those are
 * fixed when the app is packed.
 */
export type AppIconVariant = 'default';

export function appIconVariant(_themeId: string): AppIconVariant {
  return 'default';
}

/** File stem of a variant's icon files (`icon.ico`, `icon.png`). */
export function appIconStem(variant: AppIconVariant): string {
  return variant === 'default' ? 'icon' : `icon-${variant}`;
}
