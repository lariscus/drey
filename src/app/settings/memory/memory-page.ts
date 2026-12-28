// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { MemoryPageLine, MemoryPagePart } from '../../../../shared/ipc/memory';
import { visibleLine } from '../../../../shared/visible-text';
import { I18nPipe, I18nService } from '../../i18n';
import { Icon } from '../../icons/icon';
import { pressDay } from '../../skill-list';
import { SettingsCard } from '../settings-card/settings-card';
import { SettingsPane } from '../settings-pane/settings-pane';
import { MemorySettings } from './memory-settings.service';

interface Draft {
  readonly key: string;
  readonly title: string;
  readonly text: string;
}

const keyOf = ({ about, private: hidden, id }: MemoryPageLine): string => `${about}/${hidden}/${id}`;

/** All that Pia remembers, both parts on one page: he reads, changes, deletes and brings back. */
@Component({
  selector: 'app-memory-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon, SettingsCard, SettingsPane],
  host: { '(window:focus)': 'memory.load()' },
  templateUrl: './memory-page.html',
  styleUrl: './memory-page.css',
})
export class MemoryPage {
  protected readonly memory = inject(MemorySettings);
  private readonly i18n = inject(I18nService);
  /** The line he changes. What he typed stays until it is saved or cancelled. */
  protected readonly draft = signal<Draft | null>(null);
  /** The parts whose deleted lines are shown. */
  private readonly unfolded = signal<ReadonlySet<string>>(new Set());

  protected readonly parts = computed(() =>
    this.memory.parts().map((part) => ({
      about: part.about,
      name: this.memory.nameOf(part),
      problem: part.problem,
      lines: part.lines.map((line) => this.shown(line)),
      removed: part.removed.map((line) => this.shown(line)),
      unfolded: this.unfolded().has(part.about),
    })),
  );

  protected edit(line: MemoryPageLine): void {
    this.memory.fault.set('');
    this.draft.set({ key: keyOf(line), title: line.title, text: line.text });
  }

  protected type(words: Partial<Draft>): void {
    this.draft.update((draft) => (draft === null ? null : { ...draft, ...words }));
  }

  protected async save(line: MemoryPageLine): Promise<void> {
    const draft = this.draft();
    if (draft !== null && (await this.memory.change(line, line.about === 'project' ? { title: draft.title, text: draft.text } : { text: draft.text }))) {
      this.draft.set(null);
    }
  }

  protected fold(about: MemoryPagePart['about']): void {
    this.unfolded.update((all) => new Set(all.has(about) ? [...all].filter((one) => one !== about) : [...all, about]));
  }

  private shown(line: MemoryPageLine) {
    const { t } = this.i18n;
    const say = t.bind(this.i18n);
    const whose = line.by === 'owner' ? [] : [say(line.by === 'pia' ? 'settings.memory.by_pia' : 'settings.memory.by_agents')];
    const day = line.date === '' ? [] : [pressDay(this.i18n.locale, new Date(`${line.date}T12:00:00`).getTime())];
    const title = visibleLine(line.title);
    return {
      line,
      key: keyOf(line),
      title,
      // A line about him is its own title.
      text: line.text.trim() === line.title.trim() ? '' : line.text,
      meta: [...day, ...whose, ...(line.private ? [say('settings.memory.private')] : [])].join(' · '),
    };
  }
}
