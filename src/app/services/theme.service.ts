import { DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';
import { appIconStem, appIconVariant } from '../../../shared/app-icon';
import { themeAccent, type ThemeMode, type ThemePalette } from '../../../shared/theme-modes';
import { resolveMode, resolveTheme, ThemeCatalogEntry } from '../editor/themes/theme-catalog';
import { SettingsService } from './settings.service';

/**
 * Applies the theme setting (`Settings -> Appearance`, req-500) to the app.
 *
 * Drey has two modes, Dark and Light; the setting is System (the default),
 * Dark or Light. The service resolves System against the operating system's
 * `prefers-color-scheme` -- live, so a switch of the OS follows at once --
 * and writes the mode onto `<html data-theme>`. `src/styles.css` carries
 * both token sets (`:root` is Dark, `:root[data-theme='light']` Light);
 * the editor look is token-driven, so nothing else swaps. A palette on a
 * mode (Washi, req-974) is named on `<html data-palette>`. The code palette
 * (Vivid or Muted, req-976) is its own setting beside the
 * theme, named on `<html data-code-colours>`.
 *
 * Instantiated once from `App`. Exposes the resolved entry, the mode and
 * the mode's own accent as signals (`AppearanceService` resolves the
 * `'theme'` highlight colour from it).
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly settings = inject(SettingsService);

  /** The resolved catalog entry for the current `appearance.theme`. */
  readonly theme = computed<ThemeCatalogEntry>(() => resolveTheme(this.settings.appearanceTheme()));

  /** Whether the operating system asks for a dark appearance; follows a change live. */
  private readonly systemPrefersDark = signal<boolean>(true);

  /** The mode on screen: the setting's own, or the operating system's for System. */
  readonly mode = computed<ThemeMode>(() => resolveMode(this.theme(), this.systemPrefersDark()));

  /** The palette on top of the mode, or null: only an entry that fixes its mode carries one. */
  readonly palette = computed<ThemePalette | null>(() => this.theme().palette);

  /** The look's own accent -- what the `'theme'` highlight colour resolves to. */
  readonly accent = computed<string>(() => themeAccent(this.mode(), this.palette()));

  /**
   * The app mark that goes with the theme (titlebar, About) -- a file in
   * `public/`. Main picks the window icon from the same table (req-42).
   */
  readonly markUrl = computed<string>(() => `${appIconStem(appIconVariant(this.theme().id))}.png`);

  constructor() {
    this.watchSystemScheme();
    effect(() => {
      if (typeof document !== 'undefined') {
        document.documentElement.dataset['readableLine'] = this.settings.editorReadableLine() ? 'on' : 'off';
      }
    });
    // req-488: the content text size -- the editor, the transcript and the ticket document read `--content-size`.
    effect(() => {
      if (typeof document !== 'undefined') {
        document.documentElement.style.setProperty('--content-size', `${this.settings.editorTextSize()}px`);
      }
    });
    effect(() => {
      const mode = this.mode();
      if (typeof document !== 'undefined') {
        document.documentElement.dataset['theme'] = mode;
      }
    });
    effect(() => {
      if (typeof document !== 'undefined') {
        document.documentElement.dataset['codeColours'] = this.settings.appearanceCodeColours();
      }
    });
    effect(() => {
      const palette = this.palette();
      if (typeof document === 'undefined') {
        return;
      }
      if (palette) {
        document.documentElement.dataset['palette'] = palette;
      } else {
        delete document.documentElement.dataset['palette'];
      }
    });
  }

  private watchSystemScheme(): void {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    this.systemPrefersDark.set(query.matches);
    const onChange = (event: MediaQueryListEvent): void => this.systemPrefersDark.set(event.matches);
    query.addEventListener('change', onChange);
    inject(DestroyRef).onDestroy(() => query.removeEventListener('change', onChange));
  }
}
