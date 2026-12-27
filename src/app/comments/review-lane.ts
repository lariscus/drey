import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  ComponentRef,
  Directive,
  ElementRef,
  EnvironmentInjector,
  Injector,
  OnDestroy,
  OnInit,
  computed,
  createComponent,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import type { EditorView } from '@codemirror/view';
import type { ReviewLaneLayout } from '@markdown-surface/review-lane';
import { CARD_COMMENTS } from './card-comments';
import { placeLane, type LaneAnchor, type LaneItem } from './lane-placement';
import { DRAFT, ReviewCard, draftEntry, threadEntry, type LaneEntry } from './review-card';
import { drawnInText } from './review-threads';

export type { LaneEntry, PlaceRow } from './review-card';
/** An open card keeps this much room to its neighbours (board A); rows stand on the lane's 24 px lines, without any. */
const CARD_GAP = 8;
/** A row is one line of the lane's rhythm high (owner's draft A, 2026-12-15). */
const ROW_HEIGHT = 24;
/** Further than this under its line, a card is a pushed one and a hairline leads to it (board A). */
const PUSHED_FROM = 6;
/** The passage's line the hairline starts in, and the line of an open card's head or of a row it ends in (board A). */
const HEAD_LINE = 13;
const CARD_LINE = 18;
const ROW_LINE = 12;

interface Placed {
  readonly y: number;
  readonly top: number;
  readonly pushed: boolean;
  /** The hairline from the passage's line to the card's: where it starts and how long it is. */
  readonly lineTop: number;
  readonly lineHeight: number;
}

/** Reports a card's height to its lane, and whether its author is too long for the head's line. */
@Directive({
  selector: '[laneCard]',
})
export class LaneCardMeasure implements OnInit, OnDestroy {
  readonly laneCard = input.required<ReviewLane>();
  readonly laneCardId = input.required<string>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private observer: ResizeObserver | null = null;

  ngOnInit(): void {
    this.report();
    if (typeof ResizeObserver !== 'undefined') {
      // The next frame, not inside the observer's delivery: a report moves the cards, which the observer sees again.
      this.observer = new ResizeObserver(() => requestAnimationFrame(() => this.observer !== null && this.report()));
      this.observer.observe(this.host.nativeElement);
    }
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.observer = null;
  }

  private report(): void {
    const element = this.host.nativeElement;
    const head = element.querySelector<HTMLElement>('.cdh');
    this.laneCard().measured(this.laneCardId(), element.getBoundingClientRect().height, head !== null && authorOutgrowsHead(head));
  }
}

/**
 * Whether the head's parts on one line — the author at its natural width — are wider than the head. Measured
 * from the parts, not from the head's overflow: with the author on a line of its own the head no longer
 * overflows, and a decision read from the overflow would flip the card back and forth for ever.
 */
function authorOutgrowsHead(head: HTMLElement): boolean {
  const who = head.querySelector<HTMLElement>('.who');
  if (who === null) {
    return head.scrollWidth > head.clientWidth + 1;
  }
  const others: number[] = [];
  for (const child of Array.from(head.children)) {
    if (child !== who) {
      others.push(child.getBoundingClientRect().width);
    }
  }
  const gap = Number.parseFloat(getComputedStyle(head).columnGap);
  return needsOwnLine(textWidth(who), others, Number.isFinite(gap) ? gap : 0, head.clientWidth);
}

/** A text's own width, whatever width its box was given. */
function textWidth(element: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(element);
  return typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect().width : element.scrollWidth;
}

/** The arithmetic of {@link authorOutgrowsHead}: the author and every other part that takes room, with a gap between each. */
export function needsOwnLine(author: number, others: readonly number[], gap: number, room: number): boolean {
  const parts = [author, ...others].filter((width) => width > 0);
  const need = parts.reduce((sum, width) => sum + width, 0) + gap * Math.max(0, parts.length - 1);
  return need > room + 1;
}

/**
 * The cards of a note's comments and changes in the lane beside its text (req-831;
 * board A, C, D and G). The surface's lane (`review-lane.ts` of the Markdown surface) is the room — the bars and
 * the dots are its own — and tells this component where each thread's line stands ({@link layout}). One card is
 * open — the active thread, at its line — and every other thread is a row of one line (owner's draft A, 2026-12-15;
 * {@link ReviewCard} in both forms); the rows give way to the open card only as far as needed (`placeLane`), a
 * hairline leading from the line to any card that stands off it. *Expand all cards* shows every card, as before.
 *
 * The host mounts it into the lane with {@link mountReviewLane}; it is created outside any template.
 */
@Component({
  selector: 'app-review-lane',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReviewCard, LaneCardMeasure],
  templateUrl: './review-lane.html',
  styleUrl: './review-lane.css',
})
export class ReviewLane {
  /** The surface whose lane this is; `null` beside a page that is no editor. */
  readonly view = input<EditorView | null>(null);
  /** The note the surface shows — it can change under the lane. */
  readonly keyOf = input.required<() => string | null>();
  /** Where each thread's first line stands, from the top of the lane. */
  readonly layout = signal<ReviewLaneLayout>({ items: [] });

  protected readonly comments = inject(CARD_COMMENTS);

  protected readonly key = computed(() => this.keyOf()() ?? null);
  /** The note's model — the same object, changed in place: every version bump counts, as `CommentsService.current` does. */
  private readonly review = computed(
    () => {
      this.comments.revision();
      const key = this.key();
      return key === null ? null : this.comments.loadedFor(key);
    },
    { equal: () => false },
  );
  private readonly tops = computed(() => new Map(this.layout().items.map((item) => [item.id, item.top] as const)));
  private readonly draft = computed(() => {
    const draft = this.comments.draft();
    return draft !== null && draft.key === this.key() ? draft : null;
  });

  /** The threads with their cards or rows, in the order of the text; a detached one first. */
  protected readonly entries = computed<LaneEntry[]>(() => {
    const review = this.review();
    const showResolved = this.comments.showResolved();
    const draft = this.draft();
    const out: LaneEntry[] = [];
    if (draft !== null && this.tops().has(DRAFT)) {
      out.push(draftEntry(this.tops().get(DRAFT) ?? 0));
    }
    if (review === null) {
      return out;
    }
    const text = this.view()?.state.doc.toString() ?? '';
    for (const thread of review.threads()) {
      if ((thread.root.resolved && !showResolved) || drawnInText(thread)) {
        continue;
      }
      out.push(threadEntry(review, thread, text, this.tops().get(thread.root.id)));
    }
    return out.sort((a, b) => a.top - b.top);
  });

  /** Each card's height and whether its author is too long for the head's line (`LaneCardMeasure`). */
  private readonly sizes = signal<ReadonlyMap<string, readonly [number, boolean]>>(new Map());
  /**
   * The card under the pointer and where it stood when the pointer came onto it: whatever moves the lines meanwhile
   * (an edit, a change that arrives), the card under the pointer stays put, and the others are laid out around it, so
   * one that grows (its places opened) still pushes them.
   */
  private readonly pinned = signal<{ readonly id: string; readonly y: number } | null>(null);

  /**
   * The full cards (owner's draft A): the active thread, the composer and a card with its reply field or its ⋯ menu open — every
   * thread with *Expand all cards*; the others are rows. A card does not fold under the user for a reason of its own.
   */
  protected readonly openIds = computed<ReadonlySet<string>>(() => {
    const everything = this.comments.expandAll();
    const active = this.key() === this.comments.currentKey() ? this.comments.activeId() : null;
    const replying = this.comments.replyFor();
    const menu = this.comments.menuFor();
    return new Set(this.entries().filter((e) => everything || e.thread === null || e.id === active || e.id === replying || e.id === menu).map((e) => e.id));
  });

  /** Every card's place: the open one at its line, the rows around it; the card under the pointer where it stood. */
  protected readonly placed = computed<ReadonlyMap<string, Placed>>(() => this.laidOut(this.comments.hovered() !== null ? this.pinned() : null));

  /** The anchors by rank: the composer, the active card, the card with a reply field, then the card under the pointer. */
  private anchors(items: readonly LaneItem[], pin: { readonly id: string; readonly y: number } | null): LaneAnchor[] {
    const open = this.openIds();
    const active = this.key() === this.comments.currentKey() ? this.comments.activeId() : null;
    const standing = (id: string | null): LaneItem | undefined => items.find((item) => item.id === id && open.has(item.id));
    const out: LaneAnchor[] = [];
    if (!this.comments.expandAll()) {
      const ranked = [this.draft() === null ? undefined : standing(DRAFT), standing(active), standing(this.comments.replyFor()), standing(this.comments.menuFor())];
      for (const item of ranked) {
        if (item !== undefined && !out.some((anchor) => anchor.id === item.id)) {
          out.push({ id: item.id, y: item.top });
        }
      }
    }
    // The card under the pointer stays where it stood — unless it is the open one, which stands at its line.
    if (pin !== null && !out.some((anchor) => anchor.id === pin.id)) {
      out.push({ id: pin.id, y: pin.y });
    }
    return out;
  }

  /** The threads at their lines (`placeLane`), a hairline leading to every one that stands off its line. */
  private laidOut(pin: { readonly id: string; readonly y: number } | null): ReadonlyMap<string, Placed> {
    const sizes = this.sizes();
    const open = this.openIds();
    const entries = this.entries();
    const items: LaneItem[] = entries.map((entry) => ({
      id: entry.id,
      top: Math.max(0, entry.top),
      height: open.has(entry.id) ? (sizes.get(entry.id)?.[0] ?? 0) : ROW_HEIGHT,
      margin: open.has(entry.id) ? CARD_GAP : 0,
    }));
    const at = placeLane(items, this.anchors(items, pin));
    const out = new Map<string, Placed>();
    for (const entry of entries) {
      const y = at.get(entry.id) ?? 0;
      const from = entry.top + HEAD_LINE;
      const to = y + (open.has(entry.id) ? CARD_LINE : ROW_LINE);
      out.set(entry.id, {
        y,
        top: entry.top,
        pushed: !entry.detached && Math.abs(y - Math.max(0, entry.top)) > PUSHED_FROM,
        lineTop: Math.min(from, to),
        lineHeight: Math.abs(to - from),
      });
    }
    return out;
  }

  constructor() {
    effect(() => {
      const hovered = this.comments.hovered();
      untracked(() => {
        // Where the card stands on screen now — laid out around the card the pointer left, if it came from one.
        const at = hovered === null ? undefined : this.placed().get(hovered.id);
        this.pinned.set(hovered === null || at === undefined ? null : { id: hovered.id, y: at.y });
      });
    });
  }

  /** `LaneCardMeasure`: a card's height, and whether its author outgrew the head's line. */
  measured(id: string, height: number, long: boolean): void {
    // A row has its own fixed height; remembering it would stand in for the card's until the card is measured again.
    if (!untracked(() => this.openIds().has(id))) {
      return;
    }
    this.sizes.update((map) => {
      const now = map.get(id);
      if (now !== undefined && now[0] === height && now[1] === long) {
        return map;
      }
      const next = new Map(map);
      next.set(id, [height, long]);
      return next;
    });
  }

  protected isLong(id: string): boolean {
    return this.openIds().has(id) && this.sizes().get(id)?.[1] === true;
  }
}

/**
 * Puts the lane's cards into the lane a surface just showed for `view` (req-831): the component is created
 * outside any template, as a plugin's Markdown view is, attached to the app's change detection and checked once.
 * Returns what the surface's lane needs of it.
 */
export function mountReviewLane(
  injector: Injector,
  cards: HTMLElement,
  view: EditorView | null,
  keyOf: () => string | null,
): { setLayout(layout: ReviewLaneLayout): void; dispose(): void } {
  // A host of its own each time: destroying the component takes its host element with it, and the lane's room
  // must stay for the next mount (Hidden, then shown again).
  const host = document.createElement('app-review-lane');
  cards.append(host);
  const ref: ComponentRef<ReviewLane> = createComponent(ReviewLane, { environmentInjector: injector.get(EnvironmentInjector), elementInjector: injector, hostElement: host });
  ref.setInput('view', view);
  ref.setInput('keyOf', keyOf);
  const appRef = injector.get(ApplicationRef);
  appRef.attachView(ref.hostView);
  ref.changeDetectorRef.detectChanges();
  return {
    setLayout: (layout) => ref.instance.layout.set(layout),
    dispose: () => {
      appRef.detachView(ref.hostView);
      ref.destroy();
      host.remove();
    },
  };
}
