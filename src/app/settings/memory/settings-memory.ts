// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { visibleLine } from '../../../../shared/visible-text';
import { I18nPipe, I18nService } from '../../i18n';
import { pressDay } from '../../skill-list';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
import { MEMORY_SECTION, MemorySettings, waitingKey } from './memory-settings.service';

/** Settings, Assistant, *Memory*: what waits for his word, and how much Pia remembers about the owner and about the project in front (ADR-0208). */
@Component({
  selector: 'app-settings-memory',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsCard, SettingsRow],
  host: { '(window:focus)': 'memory.load()' },
  templateUrl: './settings-memory.html',
  styleUrl: './memory-page.css',
})
export class SettingsMemory {
  protected readonly memory = inject(MemorySettings);
  protected readonly section = MEMORY_SECTION;
  private readonly i18n = inject(I18nService);

  protected readonly waiting = computed(() =>
    this.memory.waiting().map((line) => ({
      line,
      key: waitingKey(line),
      pressed: this.memory.pressed().includes(waitingKey(line)),
      title: visibleLine(line.title),
      meta: [
        ...(line.replaces === undefined ? [] : [this.i18n.t('settings.memory.replaces', { old: visibleLine(line.replaces) })]),
        ...(line.from === undefined ? [] : [visibleLine(line.from)]),
        ...(line.date === '' ? [] : [pressDay(this.i18n.locale, new Date(`${line.date}T12:00:00`).getTime())]),
      ].join(' · '),
    })),
  );

  constructor() {
    void this.memory.load();
  }
}
