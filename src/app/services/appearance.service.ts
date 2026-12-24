import { Injectable, effect, inject } from '@angular/core';
import { resolveAccentHex } from '../../../shared/app-config';
import { accentForMode } from '../../../shared/theme-modes';
import { SettingsService } from './settings.service';
import { ThemeService } from './theme.service';

/**
 * Applies the app-wide look from `Settings -> Appearance` (`AppearanceConfig`)
 * to the live document:
 *
 * - the highlight colour is written onto `--accent` at the document root;
 *   the `--accent-*` tint tokens in `styles.css` are `color-mix()`ed off it,
 *   so one write re-colours chips, buttons, the text selection and the
 *   splitter hovers.
 * - the window zoom (req-475) goes through `webContents.setZoomFactor` (main process),
 *   the same path a browser's Ctrl +/- uses -- layout and pointer
 *   coordinates scale together. It resets on reload, so this re-sends it
 *   whenever the config is (re)loaded.
 *
 * This is the first code to override a `:root`-level CSS variable at
 * runtime; the editor's `fontFamily` stays
 * host-scoped to `<app-editor>`. Instantiated once from `App`.
 */
@Injectable({ providedIn: 'root' })
export class AppearanceService {
  private readonly settings = inject(SettingsService);
  private readonly theme = inject(ThemeService);

  constructor() {
    effect(() => {
      // `'theme'` (the default) means "follow the mode's own accent".
      const hex = resolveAccentHex(
        this.settings.appearanceAccent(),
        this.theme.accent(),
      );
      // req-500: fitted to the mode, so a preset or custom pick keeps its label readable in Dark, Light and on a palette.
      const fitted = accentForMode(hex, this.theme.mode(), this.theme.palette());
      if (typeof document !== 'undefined') {
        document.documentElement.style.setProperty('--accent', fitted);
      }
    });

    effect(() => {
      const factor = this.settings.appearanceZoom();
      const api = typeof window !== 'undefined' ? window.dreyApi : undefined;
      void api?.setUiZoomFactor(factor);
    });
  }
}
