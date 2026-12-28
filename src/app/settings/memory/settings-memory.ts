// i18n: catalog
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { I18nPipe } from '../../i18n';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
import { MEMORY_SECTION, MemorySettings } from './memory-settings.service';

/** Settings, Assistant, *Memory*: how much Pia remembers about the owner and about the project in front (ADR-0208). */
@Component({
  selector: 'app-settings-memory',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsCard, SettingsRow],
  host: { '(window:focus)': 'memory.load()' },
  templateUrl: './settings-memory.html',
})
export class SettingsMemory {
  protected readonly memory = inject(MemorySettings);
  protected readonly section = MEMORY_SECTION;

  constructor() {
    void this.memory.load();
  }
}
