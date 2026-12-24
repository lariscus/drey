/**
 * The lane (req-831, board A): the 288 px directly at the right edge of the text column (which
 * the host caps at a readable measure and centres, `src/styles.css`; D-292) where a
 * note's comments and changes stand as cards — 16 px of margin with a bar per changed line and a dot per
 * comment, the 256 px of the cards, and 16 px for the marker strip (`review-ruler.ts`) and the scrollbar.
 *
 * The lane is a flex item of the scroller, as tall as the document: it scrolls with the text with nothing to
 * keep in step, and the scrollbar stays at the edge of the whole column. The host decides whether the column
 * has room (`setReviewLaneRoom`), draws the cards themselves into {@link ReviewLaneConfig.mount} and hears where
 * each thread stands through {@link ReviewLaneConfig.onLayout}. Framework-free, like the marks.
 */
import type { Extension } from '@codemirror/state';
import { Facet } from '@codemirror/state';
import { EditorView, ViewPlugin, ViewUpdate } from '@codemirror/view';
import type { ReviewMark } from './review-marks';

/** All of the lane, the marker strip's and the scrollbar's 16 px included (board A). */
export const LANE_PX = 288;
/** The margin at its left: a bar per changed line, a dot per comment. */
export const LANE_MARGIN_PX = 16;
/** A card, at the least: the lane's width where the column has just room for it. */
export const LANE_CARD_PX = 256;
/** A card, at the most: wider, its lines run too long to read at the chrome's size. */
export const LANE_CARD_MAX_PX = 640;
/**
 * The lane's share of a wide column (owner, 2026-12-15: on a large monitor the cards stayed 256 px beside a text
 * 1700 px wide). A third, so the lane is never wider than the text beside it.
 */
export const LANE_SHARE = '33.333%';
/** The marker strip and the scroller's scrollbar. */
const LANE_EDGE_PX = LANE_PX - LANE_MARGIN_PX - LANE_CARD_PX;
/** The lane's width, margin and cards: the least, its share of the column, the most. */
export const LANE_BASIS = `clamp(${LANE_PX - LANE_EDGE_PX}px, ${LANE_SHARE}, ${LANE_MARGIN_PX + LANE_CARD_MAX_PX}px)`;
/** The marker strip's width (`review-ruler.ts`): the room the lane keeps for it, strip or no strip. */
const STRIP_PX = 10;
/** A comment's tick stands 5 px under the top of its line: 14 px tall, centred in the 24 px line. */
const DOT_OFFSET_PX = 5;

/**
 * Whether the column has room for the lane — the host's decision by the width of the pane (`reviewLane` of the
 * Markdown surface; `laneFits` in the pager). An extension, not a state effect: it is the surface's own
 * configuration and stands over a switch of the document, which builds the marks' state anew.
 */
export const reviewLaneRoom: Facet<boolean, boolean> = Facet.define<boolean, boolean>({ combine: (values) => values.some((on) => on) });

/** Where a thread's first line stands, from the top of the lane — the document's own coordinates, unmoved by scrolling. */
export interface ReviewLaneItem {
  readonly id: string;
  readonly top: number;
}

export interface ReviewLaneLayout {
  /** Every thread with a mark in the text, in the order of the text; a settled one only while the host shows resolved ones. */
  readonly items: readonly ReviewLaneItem[];
}

export interface ReviewLaneConfig {
  /** The marks as they are now. */
  marks(view: EditorView): readonly ReviewMark[];
  /** Whether the lane stands in the view now — the column has room, something is open or shown, the markup is not hidden. */
  shown(view: EditorView): boolean;
  /** A bar or a dot was clicked — as a click on the card. */
  onActivate(id: string): void;
  /** The pointer came onto a bar or a dot, or left them (`null`): the host makes that card the active one, or none. */
  onHover?(id: string | null): void;
  /** Where the threads stand, after every change of the text's geometry. */
  onLayout?(layout: ReviewLaneLayout): void;
  /** The lane came up for this view: the host draws the cards into `cards`; what it returns takes them away again. */
  mount(cards: HTMLElement, view: EditorView): () => void;
}

/** Where the threads, their bars and their dots stand — the lane's margin, or the left margin of the text (`review-inline.ts`). */
export interface Measured {
  readonly items: readonly ReviewLaneItem[];
  /** A bar per changed line: its top, its height and the thread it belongs to. */
  readonly bars: readonly { readonly id: string; readonly top: number; readonly height: number }[];
  /** A dot per comment: its top and the thread it belongs to. */
  readonly dots: readonly { readonly id: string; readonly top: number }[];
}

/**
 * Where each open thread's first line, its bars (one per changed line) and its dots (one per comment) stand, from
 * `origin` — the document's top in the coordinates of the element they are drawn into.
 */
export function measureMarks(view: EditorView, marks: readonly ReviewMark[], origin: number): Measured {
  const items: ReviewLaneItem[] = [];
  const bars = new Map<string, { id: string; top: number; height: number }>();
  const dots: { id: string; top: number }[] = [];
  const seen = new Set<string>();
  const lineAt = (pos: number): number => origin + view.lineBlockAt(Math.min(Math.max(0, pos), view.state.doc.length)).top;
  for (const mark of marks) {
    if (mark.settled === true) {
      continue;
    }
    if (!seen.has(mark.id)) {
      seen.add(mark.id);
      items.push({ id: mark.id, top: lineAt(mark.from) });
    }
    if (mark.kind === 'comment') {
      dots.push({ id: mark.id, top: lineAt(mark.from) + DOT_OFFSET_PX });
      continue;
    }
    // A bar per line the change touches; an insertion's bar is on the line it ends.
    let pos = mark.insert === true && mark.from === mark.to ? mark.from - 1 : mark.from;
    const end = Math.max(mark.to, mark.from);
    for (let guard = 0; guard < 10_000; guard++) {
      const block = view.lineBlockAt(Math.min(Math.max(0, pos), view.state.doc.length));
      const top = Math.round(origin + block.top);
      const key = `${top}`;
      const bar = bars.get(key);
      if (bar === undefined) {
        bars.set(key, { id: mark.id, top, height: block.height });
      } else if (block.height > bar.height) {
        bar.height = block.height;
      }
      if (block.to >= end || block.to <= pos) {
        break;
      }
      pos = block.to;
    }
  }
  return { items, bars: [...bars.values()].sort((a, b) => a.top - b.top), dots };
}

/** Draws the bars and the dots into `margin`, unless they stand as `drawn` says already; returns what is drawn now. */
export function drawMargin(margin: HTMLElement, measured: Measured, drawn: string): string {
  const key = JSON.stringify([measured.bars, measured.dots]);
  if (key === drawn) {
    return drawn;
  }
  margin.textContent = '';
  for (const bar of measured.bars) {
    const node = document.createElement('i');
    node.className = 'cm-review-bar';
    node.style.top = `${bar.top}px`;
    node.style.height = `${bar.height}px`;
    node.dataset['reviewId'] = bar.id;
    margin.append(node);
  }
  for (const dot of measured.dots) {
    const node = document.createElement('i');
    node.className = 'cm-review-dot';
    node.style.top = `${dot.top}px`;
    node.dataset['reviewId'] = dot.id;
    margin.append(node);
  }
  return key;
}

/** The lane as a view plugin over the editor's own DOM. */
export function reviewLane(config: ReviewLaneConfig): Extension[] {
  const plugin = ViewPlugin.fromClass(
    class {
      private readonly dom: HTMLElement;
      private readonly margin: HTMLElement;
      private readonly cards: HTMLElement;
      private mounted: (() => void) | null = null;
      private shown = false;
      private drawn = '';
      private laidOut = '';
      private hovered: string | null = null;

      constructor(private readonly view: EditorView) {
        this.dom = document.createElement('div');
        this.dom.className = 'cm-review-lane';
        this.margin = document.createElement('div');
        this.margin.className = 'cm-review-lane-margin';
        this.cards = document.createElement('div');
        this.cards.className = 'cm-review-lane-cards';
        this.dom.append(this.margin, this.cards);
        this.dom.addEventListener('mousedown', (event) => this.onClick(event));
        // The margin itself lets the pointer through to the lane, so a bar or a dot is the only target in it.
        // Pointer events, as the cards use: `pointerover` here comes before a card's `pointerenter`. `mouseover` comes
        // after it, and would take back the card the pointer reached from a bar.
        this.dom.addEventListener('pointerover', (event) => {
          this.setHovered(event.target instanceof Node && event.target !== this.margin && this.margin.contains(event.target) ? this.idUnder(event.target) : null);
        });
        this.dom.addEventListener('pointerout', (event) => {
          if (!(event.relatedTarget instanceof Node) || !this.dom.contains(event.relatedTarget)) {
            this.setHovered(null);
          }
        });
        view.scrollDOM.append(this.dom);
        this.dom.style.display = 'none';
        this.sync();
      }

      update(update: ViewUpdate): void {
        this.sync();
        if (update.docChanged || update.geometryChanged || update.viewportChanged || update.transactions.length > 0) {
          this.schedule();
        }
      }

      destroy(): void {
        this.unmount();
        this.dom.remove();
      }

      schedule(): void {
        this.view.requestMeasure({
          key: this,
          read: (view) => this.measure(view),
          write: (measured) => this.draw(measured),
        });
      }

      /** Shown or hidden as the state says; the host's cards come with it and go with it. */
      private sync(): void {
        const shown = config.shown(this.view);
        if (shown === this.shown) {
          return;
        }
        this.shown = shown;
        // Inline, not a class on the scroller: CodeMirror owns that element's class attribute.
        this.dom.style.display = shown ? 'block' : 'none';
        if (!shown) {
          this.unmount();
          this.margin.textContent = '';
          this.drawn = '';
          this.laidOut = '';
          this.setHovered(null);
        } else {
          // Outside the view's own update: the host mounts a component here.
          queueMicrotask(() => {
            if (this.shown && this.mounted === null && this.view.scrollDOM.contains(this.dom)) {
              this.mounted = config.mount(this.cards, this.view) ?? (() => undefined);
            }
          });
        }
        // The text column gives the lane its width: CodeMirror measures the lines anew.
        this.view.requestMeasure();
      }

      private unmount(): void {
        const unmount = this.mounted;
        this.mounted = null;
        unmount?.();
      }

      private measure(view: EditorView): Measured | null {
        if (!this.shown) {
          return null;
        }
        const scroller = view.scrollDOM;
        // Where the document starts, from the top of the lane: the content's own top under its padding, both in the
        // scroller — a distance that scrolling does not change.
        const origin =
          view.contentDOM.getBoundingClientRect().top - scroller.getBoundingClientRect().top + view.documentPadding.top - this.dom.getBoundingClientRect().top;
        return measureMarks(view, config.marks(view), origin);
      }

      private draw(measured: Measured | null): void {
        if (measured === null) {
          return;
        }
        this.drawn = drawMargin(this.margin, measured, this.drawn);
        const laidOut = JSON.stringify(measured.items);
        if (laidOut !== this.laidOut) {
          this.laidOut = laidOut;
          config.onLayout?.({ items: measured.items });
        }
      }

      private idUnder(target: EventTarget | null): string | null {
        return (target instanceof Element ? target.closest<HTMLElement>('[data-review-id]') : null)?.getAttribute('data-review-id') ?? null;
      }

      private onClick(event: MouseEvent): void {
        // Only the margin's own bars and dots: the cards are the host's.
        if (!(event.target instanceof Element) || !this.margin.contains(event.target)) {
          return;
        }
        const id = this.idUnder(event.target);
        if (id !== null) {
          event.preventDefault();
          const mark = config.marks(this.view).find((m) => m.id === id);
          config.onActivate(id);
          if (mark !== undefined) {
            this.view.dispatch({ effects: EditorView.scrollIntoView(mark.from, { y: 'center' }) });
          }
        }
      }

      private setHovered(id: string | null): void {
        if (id === this.hovered) {
          return;
        }
        this.hovered = id;
        config.onHover?.(id);
      }
    },
  );
  return [plugin];
}

export const reviewLaneTheme = EditorView.baseTheme({
  // A flex item of the scroller, as tall as the document: it scrolls with the text. Sticky, so a wide table that
  // scrolls sideways under it does not carry it away.
  '.cm-review-lane': {
    position: 'sticky',
    right: '0',
    flex: `0 0 ${LANE_BASIS}`,
    alignSelf: 'stretch',
    zIndex: '1',
    display: 'none',
  },
  // The room of the marker strip, there or not: the lane keeps its width.
  '.cm-editor[data-review-lane] .cm-scroller': { marginRight: `${STRIP_PX}px` },
  // The lane's basis for the host's column rule (`src/styles.css`): the column docks the lane at its right edge.
  '&[data-review-lane]': { '--lane-w': LANE_BASIS },
  '.cm-review-lane-margin': {
    position: 'absolute',
    left: '0',
    top: '0',
    bottom: '0',
    width: `${LANE_MARGIN_PX}px`,
    pointerEvents: 'none',
  },
  '.cm-review-lane-margin i': { position: 'absolute', pointerEvents: 'auto' },
  // req-831 (board A, E): a quiet bar per changed line.
  '.cm-review-bar': {
    left: '6px',
    width: '3px',
    borderRadius: '2px',
    background: 'var(--review-ink, var(--text-4, #9fa3aa))',
    opacity: '0.8',
  },
  // Owner, 2026-12-15: a comment is a short upright tick in the colour of its hairline — a round grey dot beside a
  // list read as a second bullet. As wide as a change's bar, shorter, and not its ink.
  '.cm-review-dot': {
    left: '6px',
    width: '3px',
    height: '14px',
    borderRadius: '2px',
    background: 'var(--comment-line, #b3997f)',
  },
  // Where the host draws the cards: the lane without its margin, as tall as the document.
  '.cm-review-lane-cards': {
    position: 'absolute',
    left: `${LANE_MARGIN_PX}px`,
    top: '0',
    right: '0',
    minHeight: '100%',
  },
});
