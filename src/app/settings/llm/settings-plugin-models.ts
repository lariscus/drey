// i18n: catalog
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import type { ModelSourceRow } from '../../../../shared/ipc-api';
import { I18nPipe, I18nService } from '../../i18n';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard, type SettingsRowData } from '../settings-card/settings-card';

/** The models plugins bring for Pia (ADR-0211): *May read private folders* for each source. No card while there is none. */
@Component({
  selector: 'app-settings-plugin-models',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsCard],
  host: { style: 'display: contents' }, // i18n-ignore: a style, not text
  template: `
    @if (rows().length > 0) {
      <app-set-card [title]="'settings.llm.plugin_models' | t" section="plugin-models" [rows]="rows()" />
    }
  `,
})
export class SettingsPluginModels {
  private readonly settings = inject(SettingsService);
  private readonly t = inject(I18nService).facade.t;
  private readonly sources = signal<readonly ModelSourceRow[]>([]);
  private readonly allowed = computed(() => this.settings.draft()?.llm.privateSources ?? []);

  protected readonly rows = computed<readonly SettingsRowData[]>(() =>
    this.sources().map(({ id, name, leavesComputer }) => ({
      key: `llm.plugin-private.${id}`, id: `llm-plugin-private-${id}`, label: this.t('settings.llm.plugin_private', { name }),
      description: this.t(leavesComputer ? 'settings.llm.plugin_private_leaves' : 'settings.llm.plugin_private_hint'),
      toggle: { value: this.allowed().includes(id), onChange: (on) => this.settings.patchLlm({ privateSources: [...this.allowed().filter((one) => one !== id), ...(on ? [id] : [])] }) },
    })),
  );

  constructor() {
    void this.read();
    const off = window.dreyApi?.onLlmCapabilitiesChanged?.(() => void this.read());
    inject(DestroyRef).onDestroy(() => off?.());
  }

  private async read(): Promise<void> {
    const rows = await window.dreyApi?.listModelSources?.().catch(() => null);
    if (rows != null) {
      this.sources.set(rows);
    }
  }
}
