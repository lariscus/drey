// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import type { SkillInTab } from '../../../shared/ipc/skills';
import type { MessageKey } from '../../../shared/i18n';
import { sameSkillText } from '../../../shared/skills';
import { visibleLine, visibleText } from '../../../shared/visible-text';
import { I18nPipe } from '../i18n';

interface FileRow {
  readonly path: string;
  readonly name: string;
  /** As he reads it before he presses, hidden signs written out; null: the file is gone. */
  readonly text: string | null;
  /** What differs from the version in use; null: nothing, or there is none. */
  readonly mark: MessageKey | null;
}

/** The files that go into use with a skill, under its line: each opens to its text. */
@Component({
  selector: 'app-skill-files',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe],
  templateUrl: './skill-files.html',
  styleUrl: './skill-files.css',
})
export class SkillFiles {
  readonly skill = input.required<Pick<SkillInTab, 'files' | 'version'>>();
  private readonly chosen = signal<string | null>(null);

  protected readonly rows = computed((): readonly FileRow[] => {
    const { files, version } = this.skill();
    const before = new Map(version?.files.map(({ path, text }) => [path, text]));
    const markOf = (path: string, text: string): MessageKey | null => {
      const was = before.get(path);
      return version === null || (was !== undefined && sameSkillText(was, text)) ? null : was === undefined ? 'skill_tab.files.new' : 'skill_tab.files.changed';
    };
    const gone = [...before.keys()].filter((path) => !files.some((file) => file.path === path));
    return [
      ...files.map(({ path, text }) => ({ path, name: visibleLine(path), text: visibleText(text), mark: markOf(path, text) })),
      ...gone.map((path) => ({ path, name: visibleLine(path), text: null, mark: 'skill_tab.files.deleted' as const })),
    ];
  });

  protected readonly open = computed(() => this.rows().find(({ path, text }) => path === this.chosen() && text !== null) ?? null);

  protected toggle(path: string): void {
    this.chosen.update((now) => (now === path ? null : path));
  }
}
