// i18n: catalog
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import type { ModelSourceRow } from '../../../../shared/ipc-api';
import { I18nPipe } from '../../i18n';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';

/** The models plugins bring for Pia (ADR-0211): *May read private folders* for each source. No card while there is none. */
@Component({
  selector: 'app-settings-plugin-models',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsCard, SettingsRow],
  host: { style: 'display: contents' }, // i18n-ignore: a style, not text
  template: `
    @if (sources().length > 0) {
      <app-set-card [title]="'settings.llm.plugin_models' | t" section="plugin-models">
        @for (source of sources(); track source.id) {
          <app-set-row
            [key]="'llm.plugin-private.' + source.id"
            [for]="'llm-plugin-private-' + source.id"
            [label]="'settings.llm.plugin_private' | t: { name: source.name }"
            [description]="(source.leavesComputer ? 'settings.llm.plugin_private_leaves' : 'settings.llm.plugin_private_hint') | t"
          >
            <input
              [id]="'llm-plugin-private-' + source.id"
              type="checkbox"
              role="switch"
              class="sc-switch"
              [checked]="allowed().includes(source.id)"
              (change)="allow(source.id, $any($event.target).checked)"
            />
          </app-set-row>
        }
      </app-set-card>
    }
  `,
})
export class SettingsPluginModels {
  private readonly settings = inject(SettingsService);
  protected readonly sources = signal<readonly ModelSourceRow[]>([]);
  protected readonly allowed = computed(() => this.settings.draft()?.llm.privateSources ?? []);

  constructor() {
    void this.read();
    const off = window.dreyApi?.onLlmCapabilitiesChanged?.(() => void this.read());
    inject(DestroyRef).onDestroy(() => off?.());
  }

  protected allow(source: string, yes: boolean): void {
    this.settings.patchLlm({ privateSources: [...this.allowed().filter((id) => id !== source), ...(yes ? [source] : [])] });
  }

  private async read(): Promise<void> {
    const rows = await window.dreyApi?.listModelSources?.().catch(() => null);
    if (rows != null) {
      this.sources.set(rows);
    }
  }
}
