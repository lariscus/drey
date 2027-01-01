import { Injectable, computed, effect, inject } from '@angular/core';
import { I18nService } from '../i18n';
import { KeybindingService, type Command } from '../keybindings';
import { EditorService } from '../services/editor.service';
import { PluginCatalogService } from '../services/plugin-catalog.service';
import { pluginFileUrl } from '../services/plugin-file-url';
import { SettingsService } from '../services/settings.service';
import { buildShortcutsMarkdown } from './shortcuts-doc';

/**
 * The Help menu's backing service (ADR-0070): opens the bundled user
 * manual, the manuals of plugins and the generated keyboard shortcuts document as read-only,
 * pinned editor tabs (`EditorService.openHelpDoc`).
 *
 * The manual ships in the app bundle -- `scripts/sync-manual.mjs` mirrors
 * `docs/manual/` into `public/manual/`, Angular copies it under the app
 * origin, and the page's own origin serves it in dev (`ng serve`) and
 * packaged (`app://`) alike. Fetched relative, never absolute, so the
 * same code path works everywhere; a fetch error is surfaced through the
 * editor's error line (a manual missing from the build is a packaging
 * bug, not a user problem).
 */
@Injectable({ providedIn: 'root' })
export class HelpService {
  private readonly editor = inject(EditorService);
  private readonly keys = inject(KeybindingService);
  private readonly settings = inject(SettingsService);
  private readonly catalog = inject(PluginCatalogService);
  private readonly i18n = inject(I18nService);

  /** The manuals of the plugins that run, each with its command in the palette. */
  readonly pluginManuals = computed(() =>
    this.catalog.plugins().flatMap(({ id, name, status, manifest }) =>
      status === 'active' && manifest.manual !== undefined && !this.catalog.stopped().has(id)
        ? [{ id, title: this.i18n.t('help.plugin_manual', { plugin: name }), url: pluginFileUrl(id, manifest.manual) }]
        : [],
    ),
  );

  constructor() {
    effect((onCleanup) => {
      const commands = this.pluginManuals().map(({ id, title }): Command => ({
        id: `help.manual.${id}`,
        label: this.i18n.t('help.open_plugin_manual', { title }),
        run: () => void this.openPluginManual(id),
      }));
      commands.forEach((command) => this.keys.register(command));
      onCleanup(() => commands.forEach((command) => this.keys.unregister(command)));
    });
  }

  /** Where the bundled manual lives under the app origin. */
  static readonly MANUAL_URL = 'manual/manual.md';
  /** The manual tab's path / key in the vault-less help namespace. */
  static readonly MANUAL_PATH = 'help/manual.md';
  /** The shortcuts tab's path / key. */
  static readonly SHORTCUTS_PATH = 'help/shortcuts.md';

  /** Help -> "User manual" (F1): opens the bundled manual read-only. */
  async openManual(): Promise<void> {
    await this.openFrom(HelpService.MANUAL_URL, HelpService.MANUAL_PATH, 'User manual');
  }

  /** The manual a plugin brings in its package, read the same way. */
  async openPluginManual(id: string): Promise<void> {
    const manual = this.pluginManuals().find((one) => one.id === id);
    if (manual !== undefined) {
      await this.openFrom(manual.url, `help/${id}/manual.md`, manual.title);
    }
  }

  private async openFrom(url: string, path: string, title: string): Promise<void> {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      this.editor.openHelpDoc(path, title, await response.text(), url.slice(0, url.lastIndexOf('/') + 1));
    } catch {
      this.editor.error.set(this.i18n.t('help.manual_missing', { title }));
    }
  }

  /** Help -> "Keyboard shortcuts": opens the generated list read-only. */
  openShortcuts(): void {
    this.editor.openHelpDoc(
      HelpService.SHORTCUTS_PATH,
      'Keyboard shortcuts',
      buildShortcutsMarkdown(
        this.keys.all(),
        this.keys.fixed(),
        this.settings.config()?.keybindings.capture,
      ),
    );
  }
}
