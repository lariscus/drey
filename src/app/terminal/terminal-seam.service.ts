import { Injectable, inject } from '@angular/core';
import type { TerminalHandle, TerminalOptions, TerminalSeam } from '../../../shared/plugin-api/renderer';
import { ThemeService } from '../services/theme.service';
import { I18nService } from '../i18n';
import type { XtermDeps } from './xterm-terminal';

type XtermRuntime = typeof import('./xterm-terminal');

/**
 * `api.ui.terminal` (SDK 1.101, req-601b, ADR-0044): the base
 * owns xterm.js and hands plugins terminals. The xterm chunk loads on the
 * first `create` and stays; the theme follows the mode and the accent (a
 * change of either re-themes every open terminal).
 */
@Injectable({ providedIn: 'root' })
export class TerminalSeamService implements TerminalSeam {
  private readonly theme = inject(ThemeService);
  private readonly i18n = inject(I18nService);
  private runtime: Promise<XtermRuntime> | null = null;
  private readonly themeListeners = new Set<() => void>();
  private observer: MutationObserver | null = null;

  async create(element: HTMLElement, options: TerminalOptions = {}): Promise<TerminalHandle> {
    this.runtime ??= import('./xterm-terminal').catch((error: unknown) => {
      // A failed load is not kept: the next `create` (the pane's Restart) tries again.
      this.runtime = null;
      throw error;
    });
    const [runtime] = await Promise.all([this.runtime, this.loadStylesheet()]);
    return runtime.createXtermTerminal(element, options, this.deps());
  }

  /** xterm.js's stylesheet (`xterm.css`, built with `inject: false` like `pickers.css`), linked once. */
  private stylesheet: Promise<void> | null = null;

  private loadStylesheet(): Promise<void> {
    this.stylesheet ??= new Promise<void>((resolve) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'xterm.css';
      link.addEventListener('load', () => resolve());
      link.addEventListener('error', () => resolve());
      document.head.append(link);
    });
    return this.stylesheet;
  }

  private deps(): XtermDeps {
    return {
      token: (name) => getComputedStyle(document.documentElement).getPropertyValue(name),
      mode: () => this.theme.mode(),
      openLink: (uri) => void window.dreyApi?.openExternal(uri),
      openHint: () => this.i18n.t('links.open_with'),
      onThemeChange: (listener) => {
        this.themeListeners.add(listener);
        this.watchRoot();
        return () => this.themeListeners.delete(listener);
      },
    };
  }

  /**
   * The accent is written to the root's inline style, the mode to its
   * `data-theme` and a palette to `data-palette`; the computed tokens are only current once the style
   * applied, so the terminals re-read them after the attribute changed.
   */
  private watchRoot(): void {
    if (this.observer !== null || typeof MutationObserver === 'undefined') {
      return;
    }
    this.observer = new MutationObserver(() => this.notifyTheme());
    this.observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-palette', 'style'] });
  }

  private notifyTheme(): void {
    for (const listener of [...this.themeListeners]) {
      listener();
    }
  }
}
