import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject, input } from '@angular/core';
import type { MessageKey } from '../../../shared/i18n';
import type { SdkTaskRecord } from '../../../shared/plugin-api';
import { I18nPipe, I18nService } from '../i18n';
import { Icon, type IconName } from '../icons/icon';
import { EditorService } from '../services/editor.service';
import { ToastService } from '../states';
import type { TopicSession } from './topic-session';
import type { ShownTask } from './topic-tasks';
import { dueLabel, taskText } from './topic-text';

/** So many tasks stand there before the rest is asked for. */
const SHOWN_TASKS = 5;

const PRIORITIES: Readonly<Record<NonNullable<SdkTaskRecord['priority']>, { readonly icon: IconName; readonly label: MessageKey }>> = {
  highest: { icon: 'arrow-up', label: 'topic.task.highest' },
  high: { icon: 'arrow-up', label: 'topic.task.high' },
  low: { icon: 'arrow-down', label: 'topic.task.low' },
};

/** The topic's open tasks. One that is done stays in its place, struck through, until the page is read again. */
@Component({
  selector: 'app-topic-task-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './topic-task-list.css',
  imports: [I18nPipe, Icon],
  template: `
    <h2 class="topic-tasks-title">{{ 'topic.tasks' | t }} <span>{{ session().openTasks() }}</span></h2>
    <ul>
      @for (row of rows(); track row.shown.task) {
        <li [class.done]="row.shown.done">
          <button
            type="button"
            class="topic-box"
            role="checkbox"
            [attr.aria-checked]="row.shown.done"
            [attr.aria-label]="row.text"
            [title]="(row.shown.done ? 'topic.task.reopen' : 'topic.task.finish') | t"
            [disabled]="row.shown.busy"
            (click)="toggle(row.shown)"
          >
            <app-icon name="check" />
          </button>
          <button type="button" class="topic-task-text" [title]="'topic.task.open_note' | t" (click)="open(row.shown.task)">{{ row.text }}</button>
          @if (row.priority; as priority) {
            <span class="topic-badge"><app-icon [name]="priority.icon" />{{ priority.label | t }}</span>
          }
          @if (row.due; as due) {
            <span class="topic-badge" [class]="due.state"><app-icon name="calendar" />{{ due.text }}</span>
          }
        </li>
      }
    </ul>
    @if (more() > 0) {
      <button type="button" class="topic-more" (click)="session().allTasks.set(true)">
        <app-icon name="chevron-down" /><span>{{ 'topic.more' | t: { count: more() } }}</span>
      </button>
    }
  `,
})
export class TopicTaskList {
  readonly session = input.required<TopicSession>();

  private readonly i18n = inject(I18nService);
  private readonly editor = inject(EditorService);
  private readonly toasts = inject(ToastService);

  protected readonly rows = computed(() => {
    const { topic, tasks, allTasks } = this.session();
    const now = new Date();
    return (allTasks() ? tasks() : tasks().slice(0, SHOWN_TASKS)).map((shown) => ({
      shown,
      text: taskText(shown.task, topic),
      priority: shown.task.priority === null ? null : PRIORITIES[shown.task.priority],
      due: shown.task.due === null ? null : dueLabel(this.i18n, shown.task.due, now, shown.task.remind),
    }));
  });
  protected readonly more = computed(() => this.session().tasks().length - this.rows().length);

  protected async toggle(row: ShownTask): Promise<void> {
    const problem = await this.session().setDone(row, !row.done);
    if (problem !== null) {
      this.toasts.show({ kind: 'error', text: problem });
    }
  }

  protected open({ path, line, vaultId }: SdkTaskRecord): void {
    void this.editor.openFileAt(path, line, vaultId);
  }
}
