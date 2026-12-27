import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  type ComponentRef,
  EnvironmentInjector,
  type Injector,
  computed,
  createComponent,
  inject,
  input,
} from '@angular/core';
import type { EditorView } from '@codemirror/view';
import { CARD_COMMENTS } from './card-comments';
import { DRAFT, ReviewCard, draftEntry, threadEntry, type LaneEntry } from './review-card';
import { drawnInText } from './review-threads';

/**
 * The cards in the text (req-832; the concept of req-776 D1 and §6, board H): where the worked column has no room
 * for the lane, each thread's card stands under its passage — the surface's block widget (`review-inline.ts` of
 * the Markdown surface) is the room, and this component draws the card of thread `id` into it; `id` null is the
 * top of the note, where the cards that lost their passage stand (*Detached*). One card is open at a time — the
 * active one, or the composer; the others are rows, and a click on a row opens it and closes the one that was
 * open. The cards are the lane's ({@link ReviewCard}), so what a card does is the same in both places.
 *
 * The host mounts one per widget with {@link mountReviewInlineCard}; it is created outside any template.
 */
@Component({
  selector: 'app-review-inline-cards',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReviewCard],
  host: { '[class.empty]': 'entries().length === 0' },
  templateUrl: './review-inline-cards.html',
  styleUrl: './review-inline-cards.css',
})
export class ReviewInlineCards {
  /** The surface the cards stand in; `null` in a page that is no editor. */
  readonly view = input<EditorView | null>(null);
  /** The note the surface shows — it can change under the cards. */
  readonly keyOf = input.required<() => string | null>();
  /** The thread whose card this is; `null`: the top of the note, the detached ones. */
  readonly id = input.required<string | null>();

  protected readonly comments = inject(CARD_COMMENTS);

  protected readonly key = computed(() => this.keyOf()() ?? null);

  /** The card or cards this widget holds. */
  protected readonly entries = computed<LaneEntry[]>(() => {
    this.comments.revision();
    const key = this.key();
    const id = this.id();
    const review = key === null ? null : this.comments.loadedFor(key);
    if (id === DRAFT) {
      const draft = this.comments.draft();
      return draft !== null && draft.key === key ? [draftEntry(0)] : [];
    }
    if (review === null) {
      return [];
    }
    const text = this.view()?.state.doc.toString() ?? '';
    if (id !== null) {
      const thread = review.threads().find((t) => t.root.id === id);
      return thread === undefined ? [] : [threadEntry(review, thread, text, 0)];
    }
    // The top: the threads with no passage in the text — open ones, and settled ones while they are shown.
    const showResolved = this.comments.showResolved();
    const marked = new Set([...review.marks(), ...review.settledMarks()].map((mark) => mark.id));
    return review
      .threads()
      .filter((t) => !marked.has(t.root.id) && (showResolved || !t.root.resolved) && !drawnInText(t))
      .map((t) => threadEntry(review, t, text, undefined));
  });

  /** The open card: the active one of the note he works on (a click on a row makes it so). */
  protected isOpen(entry: LaneEntry): boolean {
    const key = this.key();
    return entry.thread === null || (key !== null && key === this.comments.currentKey() && this.comments.activeId() === entry.id);
  }
}

/** Draws the card of thread `id` (`null`: the top of the note) into the surface's widget `dom`; returns its dispose. */
export function mountReviewInlineCard(injector: Injector, dom: HTMLElement, id: string | null, view: EditorView | null, keyOf: () => string | null): () => void {
  const host = document.createElement('app-review-inline-cards');
  dom.append(host);
  const ref: ComponentRef<ReviewInlineCards> = createComponent(ReviewInlineCards, { environmentInjector: injector.get(EnvironmentInjector), elementInjector: injector, hostElement: host });
  ref.setInput('view', view);
  ref.setInput('keyOf', keyOf);
  ref.setInput('id', id);
  const appRef = injector.get(ApplicationRef);
  appRef.attachView(ref.hostView);
  ref.changeDetectorRef.detectChanges();
  return () => {
    appRef.detachView(ref.hostView);
    ref.destroy();
    host.remove();
  };
}
