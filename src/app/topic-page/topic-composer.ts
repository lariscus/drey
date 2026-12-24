import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, afterNextRender, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { formatDate } from '../../../shared/timestamp';
import { MarkdownSurface } from '../editor/markdown-surface/markdown-surface';
import { I18nPipe, I18nService } from '../i18n';
import { Icon } from '../icons/icon';
import { EditorService } from '../services/editor.service';
import { SpellcheckService } from '../services/spellcheck.service';
import type { TopicSession } from './topic-session';

/** The field at the foot of the page. Its words leave it only when today's note has them. */
@Component({
  selector: 'app-topic-composer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './topic-composer.css',
  imports: [I18nPipe, Icon, MarkdownSurface],
  template: `
    @if (session().problem(); as reason) {
      <p class="topic-problem status-error" role="alert">{{ 'topic.write.not_saved' | t: { reason } }}</p>
    }
    <div class="topic-box-field" #field>
      <app-markdown-surface class="topic-field" [compact]="true" [submitOnEnter]="false" [spellcheck]="spelling" (docChanged)="typed($event)" />
      <div class="topic-field-foot">
        <span class="topic-pill" [style.color]="pill().fg" [style.background]="pill().bg">#{{ session().topic }}</span>
        <button type="button" class="topic-target" [title]="'topic.write.open_today' | t" (click)="openToday()">
          <app-icon name="calendar" /><span>{{ 'topic.write.today' | t }}</span>
        </button>
        <button type="button" class="icon-btn topic-save" [class.primary]="canSave()" [disabled]="!canSave()" [title]="saveTitle()" [attr.aria-label]="saveTitle()" (click)="save()">
          <app-icon name="arrow-up" />
        </button>
      </div>
    </div>
  `,
})
export class TopicComposer {
  readonly session = input.required<TopicSession>();
  /** The topic's colours. */
  readonly pill = input.required<{ readonly fg: string; readonly bg: string }>();
  private readonly editor = inject(EditorService);
  private readonly i18n = inject(I18nService);
  protected readonly spelling = inject(SpellcheckService).makeSource();
  private readonly surface = viewChild.required(MarkdownSurface);
  private readonly field = viewChild.required<ElementRef<HTMLElement>>('field');
  private readonly text = signal('');
  /** The editor of the field stands: before that it takes no text. */
  private readonly isReady = signal(false);

  protected readonly canSave = computed(() => this.text().trim() !== '' && !this.session().saving());
  protected readonly saveTitle = computed(() =>
    this.i18n.t(this.session().saving() ? 'topic.write.saving' : this.canSave() ? 'topic.write.save' : 'topic.write.nothing'),
  );

  constructor() {
    afterNextRender(() => this.isReady.set(true));
    effect(() => {
      const surface = this.surface();
      const { topic, drafts, written } = this.session();
      written();
      if (!this.isReady()) {
        return;
      }
      untracked(() => {
        surface.loadDocument(drafts.get(topic));
        this.text.set(surface.getContent());
        surface.view?.contentDOM.setAttribute('aria-label', this.i18n.t('topic.write.field', { topic }));
      });
    });
    effect(() => {
      const isSaving = this.session().saving();
      this.surface().setInputLock(isSaving ? 'disabled' : null);
    });
    // Before the editor's own keys: they give Ctrl+Enter to the task on the line.
    effect((onCleanup) => {
      const field = this.field().nativeElement;
      const onKey = (event: KeyboardEvent): void => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
          event.preventDefault();
          event.stopPropagation();
          void this.save();
        }
      };
      field.addEventListener('keydown', onKey, true);
      onCleanup(() => field.removeEventListener('keydown', onKey, true));
    });
  }

  protected typed(text: string): void {
    const { topic, drafts, problem } = this.session();
    this.text.set(text);
    if (!drafts.set(topic, text)) {
      problem.set(this.i18n.t('topic.write.not_kept'));
    }
  }

  protected async save(): Promise<void> {
    if (this.canSave()) {
      await this.session().write(this.text());
      this.surface().focus();
    }
  }

  protected openToday(): void {
    void this.editor.openDailyNote(formatDate(new Date()));
  }
}
