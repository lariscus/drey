import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, output, untracked, viewChild } from '@angular/core';
import { createFoldToggle, hiddenLinesOf, type FoldToggle } from '@cards/fold-toggle';
import type { TopicEntry } from '../../../shared/ipc-api';
import { I18nService } from '../i18n';
import { createIconElement } from '../icons/icon';
import { EditorService } from '../services/editor.service';
import { TopicExcerpt } from './topic-excerpt';
import { dayLabel, entryHint, placeLabel } from './topic-text';

/** So many lines of a long entry stand before it is opened. */
const SHOWN_LINES = 5;

/** One entry: its day and place, which open the note there, and its text, cut when it is long. */
@Component({
  selector: 'app-topic-entry',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TopicExcerpt],
  template: `
    <div role="heading" [attr.aria-level]="level()">
      <button type="button" class="topic-entry-head" [title]="hint()" (click)="open()">
        <span class="topic-day">{{ day() }}</span><span class="topic-place">{{ place() }}</span>
      </button>
    </div>
    @if (entry().text !== '') {
      <div #root class="topic-entry-body">
        <app-topic-excerpt #text class="topic-text" [entry]="entry()" [label]="day() + ', ' + place()" (drawn)="measure()" />
      </div>
    }
  `,
})
export class TopicEntryView {
  readonly entry = input.required<TopicEntry>();
  /** Its place among the page's headings. */
  readonly level = input(2);
  readonly whole = input(false);
  readonly wholeChange = output<boolean>();

  private readonly i18n = inject(I18nService);
  private readonly editor = inject(EditorService);
  private readonly root = viewChild<ElementRef<HTMLElement>>('root');
  private readonly text = viewChild('text', { read: ElementRef<HTMLElement> });
  private fold: FoldToggle | null = null;

  protected readonly day = computed(() => dayLabel(this.i18n, this.entry().day, new Date()));
  protected readonly place = computed(() => placeLabel(this.entry()));
  protected readonly hint = computed(() => entryHint(this.i18n, this.entry()));

  constructor() {
    effect((onCleanup) => {
      const root = this.root()?.nativeElement;
      const text = this.text()?.nativeElement;
      if (root === undefined || text === undefined) {
        return;
      }
      const fold = this.createFold(root, text, untracked(this.whole));
      this.fold = fold;
      fold.measure();
      onCleanup(() => {
        fold.button.remove();
        fold.foldBack.remove();
        this.fold = null;
      });
    });
    // All of them at once, from the page's menu.
    effect(() => {
      const whole = this.whole();
      if (this.fold !== null && this.fold.isExpanded() !== whole) {
        (whole ? this.fold.button : this.fold.foldBack).click();
      }
    });
  }

  protected measure(): void {
    this.fold?.measure();
  }

  protected open(): void {
    const { path, line, vaultId } = this.entry();
    void this.editor.openFileAt(path, line, vaultId);
  }

  private createFold(root: HTMLElement, body: HTMLElement, expanded: boolean): FoldToggle {
    const name = untracked(() => this.day());
    return createFoldToggle({
      root,
      body,
      host: root,
      className: 'topic-more',
      openClass: 'is-open',
      foldedClass: 'is-folded',
      foldBack: { kind: 'below' },
      icon: (chevron) => createIconElement(chevron),
      moreLabel: (count) => this.i18n.t('topic.entry.more_lines', { count }),
      moreHint: this.i18n.t('topic.entry.show_whole', { name }),
      foldLabel: this.i18n.t('topic.entry.fold', { name }),
      expanded,
      hiddenLines: () => hiddenLinesOf(body, SHOWN_LINES),
      onToggle: (isOpen) => this.wholeChange.emit(isOpen),
    });
  }
}
