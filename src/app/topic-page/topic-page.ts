import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import type { TopicEntry } from '../../../shared/ipc-api';
import { tagChipColors } from '../../../shared/tag-style';
import { I18nPipe, I18nService } from '../i18n';
import { Icon } from '../icons/icon';
import { KeybindingService } from '../keybindings';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';
import { State } from '../states';
import { TagVocabularyService } from '../tags';
import { TopicComposer } from './topic-composer';
import { TopicEntryView } from './topic-entry';
import type { TopicSession } from './topic-session';
import { TopicTaskList } from './topic-task-list';
import { monthLabel } from './topic-text';

/** The menu's width, for its place under its button. */
const MENU_WIDTH = 248;
/** Reading longer than this shows that something is coming (`docs/agents/ui.md`, "Designed states"). */
const LOADING_AFTER_MS = 400;

/**
 * The page of one topic: its open tasks, every entry that names it, the newest first, and at the foot the field to write
 * on. The page only reads: a text is changed in its note, where the head of an entry leads. Its styles are global under
 * `.topic-page`, for they reach into the Markdown surfaces and the folds of the entries.
 */
@Component({
  selector: 'app-topic-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [I18nPipe, Icon, OverlayGuardDirective, State, TopicComposer, TopicEntryView, TopicTaskList],
  templateUrl: './topic-page.html',
  styleUrl: './topic-page.css',
  host: { class: 'topic-page', '(document:keydown.escape)': 'closeMenu()' },
})
export class TopicPageView {
  readonly session = input.required<TopicSession>();

  private readonly i18n = inject(I18nService);
  private readonly keys = inject(KeybindingService);
  private readonly vocabulary = inject(TagVocabularyService);
  private readonly scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  private readonly more = viewChild.required<ElementRef<HTMLElement>>('more');

  protected readonly menuAt = signal<{ readonly x: number; readonly y: number } | null>(null);
  protected readonly isSlow = signal(false);
  protected readonly page = computed(() => this.session().page());
  protected readonly pill = computed(() => {
    this.vocabulary.stylesRevision();
    return tagChipColors(this.vocabulary.styleFor(this.session().topic).color);
  });
  protected readonly counts = computed(() => {
    const page = this.page();
    return page === null ? '' : this.i18n.t('topic.counts', { entries: page.months.reduce((sum, { count }) => sum + count, 0), notes: page.notes });
  });
  protected readonly unread = computed(() => this.page()?.unread ?? []);

  constructor() {
    effect((onCleanup) => {
      const timer = setTimeout(() => this.isSlow.set(true), LOADING_AFTER_MS);
      onCleanup(() => clearTimeout(timer));
    });
    effect(() => this.takeFocus());
    // His place in the page, once the entries of before stand there again.
    effect(() => {
      const session = this.session();
      if (session.page() !== null) {
        const top = untracked(() => session.scrollTop);
        requestAnimationFrame(() => (this.scroller().nativeElement.scrollTop = top));
      }
    });
    effect(() => {
      const session = this.session();
      if (session.written() > 0) {
        session.scrollTop = 0;
      }
    });
  }

  protected isWhole({ id }: TopicEntry): boolean {
    return this.session().allWhole() || this.session().whole().has(id);
  }

  protected monthName(month: string): string {
    return monthLabel(this.i18n, month);
  }

  protected scrolled(): void {
    this.session().scrollTop = this.scroller().nativeElement.scrollTop;
  }

  protected search(): void {
    this.keys.run('search.open', { tag: this.session().topic });
  }

  protected refresh(): void {
    this.closeMenu();
    void this.session().load();
  }

  protected toggleAllWhole(): void {
    this.closeMenu();
    this.session().allWhole.update((all) => !all);
    this.session().whole.set(new Set());
  }

  protected toggleMenu(): void {
    const { right, bottom } = this.more().nativeElement.getBoundingClientRect();
    this.menuAt.update((open) => (open === null ? { x: Math.max(8, right - MENU_WIDTH), y: bottom + 4 } : null));
  }

  protected closeMenu(): void {
    this.menuAt.set(null);
  }

  /** On opening the title has the focus: a screen reader says the topic, and the arrow keys scroll. */
  private takeFocus(): void {
    const session = this.session();
    const title = this.title().nativeElement;
    session.page();
    if (session.wantsFocus) {
      session.wantsFocus = false;
      title.focus({ preventScroll: true });
    }
  }
}
