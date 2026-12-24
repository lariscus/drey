/**
 * The cards in the text (req-832; the concept of req-776 D1 and §6, board H): where the worked column cannot spare
 * the lane (`review-lane.ts`), a note's comments and changes stand in the text, each under the passage it is on —
 * one open at a time, the others a row — and the bars and the dots sit in the left margin of the text. Nothing is
 * covered and no dock moves by itself.
 *
 * The cards are block widgets, so CodeMirror gives them their room and their height; the host draws a card into
 * each ({@link ReviewInlineConfig.mountCard}) and takes it away again. A first widget at the top of the note holds
 * the cards that have lost their passage (*Detached*). Framework-free, like the marks and the lane.
 */
import type { EditorState, Extension, Range, StateField } from '@codemirror/state';
import { Facet } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view';
import { drawMargin, LANE_MARGIN_PX, measureMarks } from './review-lane';
import type { ReviewMark } from './review-marks';

/**
 * Whether the cards stand in the text of this surface — the host's decision: the column is the one he works in,
 * and it has no room for the lane. Like `reviewLaneRoom`, an extension of the surface, not a state effect.
 */
export const reviewInlineRoom: Facet<boolean, boolean> = Facet.define<boolean, boolean>({ combine: (values) => values.some((on) => on) });

export interface ReviewInlineConfig {
  /** The marks as they are in `state`; `null` while the text shows none (Hidden, or no thread). */
  marks(state: EditorState): readonly ReviewMark[] | null;
  /**
   * Draws the card of thread `id` into `dom` — `null`: the top of the note, where the detached cards stand. Called
   * when the widget comes up; what it returns takes the card away again.
   */
  mountCard(dom: HTMLElement, id: string | null, view: EditorView): () => void;
  /** A bar or a dot was clicked — as a click on the card. */
  onActivate(id: string): void;
  /** The pointer came onto a bar or a dot, or left them (`null`). */
  onHover?(id: string | null): void;
}

/** What a card's room is estimated at before it is drawn: a row. */
const ROW_PX = 44;

class InlineCardWidget extends WidgetType {
  constructor(
    private readonly id: string | null,
    private readonly mount: ReviewInlineConfig['mountCard'],
  ) {
    super();
  }

  override eq(other: InlineCardWidget): boolean {
    return other.id === this.id;
  }

  override get estimatedHeight(): number {
    return this.id === null ? 0 : ROW_PX;
  }

  /** The card's own controls — its buttons and its fields — are the host's; CodeMirror leaves them alone. */
  override ignoreEvent(): boolean {
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement('div');
    dom.className = this.id === null ? 'cm-review-inline cm-review-inline-top' : 'cm-review-inline';
    if (this.id !== null) {
      dom.dataset['reviewCard'] = this.id;
    }
    const mounted: { dispose: (() => void) | null; gone: boolean; observer: ResizeObserver | null } = { dispose: null, gone: false, observer: null };
    MOUNTED.set(dom, mounted);
    // Outside the view's own update: the host creates a component here.
    queueMicrotask(() => {
      if (!mounted.gone) {
        mounted.dispose = this.mount(dom, this.id, view);
      }
    });
    if (typeof ResizeObserver !== 'undefined') {
      // The card grows and shrinks (opened, a reply field): CodeMirror measures its room anew.
      mounted.observer = new ResizeObserver(() => view.requestMeasure());
      mounted.observer.observe(dom);
    }
    return dom;
  }

  override destroy(dom: HTMLElement): void {
    const mounted = MOUNTED.get(dom);
    if (mounted !== undefined) {
      mounted.gone = true;
      mounted.observer?.disconnect();
      mounted.dispose?.();
      MOUNTED.delete(dom);
    }
  }
}

const MOUNTED = new WeakMap<HTMLElement, { dispose: (() => void) | null; gone: boolean; observer: ResizeObserver | null }>();

/** A list item's first line: a bullet or a number, at any depth. */
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;
/** A table's row. */
const TABLE_ROW = /^\s*\|/;

/**
 * Where the card of the passage holding `pos` stands — the end of the nearest unit that can carry a card under it
 * (owner, 2026-12-15: a card under the last item of a long list was far from the item it is about): a heading is a
 * unit of its own; a list item with its continuation lines, so the card stands before the next item; a table as a
 * whole, so the card stands under its last row; else the paragraph, up to a blank line, a heading, a fence, a list
 * item or a table.
 */
export function passageEnd(state: EditorState, pos: number): number {
  const doc = state.doc;
  let line = doc.lineAt(Math.min(Math.max(0, pos), doc.length));
  if (/^\s{0,3}#{1,6}\s/.test(line.text)) {
    return line.to;
  }
  const table = TABLE_ROW.test(line.text);
  while (line.number < doc.lines) {
    const next = doc.line(line.number + 1);
    if (next.text.trim() === '' || /^\s{0,3}(#{1,6}\s|```|~~~)/.test(next.text)) {
      break;
    }
    if (table !== TABLE_ROW.test(next.text) || (!table && LIST_ITEM.test(next.text))) {
      break;
    }
    line = next;
  }
  return line.to;
}

/** The cards in the text: one under each thread's passage, in the order of the text, and the top one. */
function cardsOf(state: EditorState, config: ReviewInlineConfig): DecorationSet {
  const marks = state.facet(reviewInlineRoom) ? config.marks(state) : null;
  if (marks === null || marks.length === 0) {
    return Decoration.none;
  }
  // A thread's card stands under the passage of its first place.
  const first = new Map<string, ReviewMark>();
  for (const mark of marks) {
    const before = first.get(mark.id);
    if (before === undefined || mark.from < before.from) {
      first.set(mark.id, mark);
    }
  }
  const ordered = [...first.values()].sort((a, b) => a.from - b.from || a.to - b.to);
  const ranges: Range<Decoration>[] = [Decoration.widget({ widget: new InlineCardWidget(null, config.mountCard), block: true, side: -1 }).range(0)];
  for (const mark of ordered) {
    const at = passageEnd(state, Math.max(mark.from, mark.to));
    ranges.push(Decoration.widget({ widget: new InlineCardWidget(mark.id, config.mountCard), block: true, side: 1 }).range(at));
  }
  return Decoration.set(ranges, true);
}

/** The bars and the dots in the left margin of the text, as the lane's margin draws them (board H, pin 4). */
function leftMargin(config: ReviewInlineConfig): Extension {
  return ViewPlugin.fromClass(
    class {
      private readonly margin: HTMLElement;
      private drawn = '';
      private shown = false;
      private hovered: string | null = null;

      constructor(private readonly view: EditorView) {
        this.margin = document.createElement('div');
        this.margin.className = 'cm-review-inline-margin';
        this.margin.style.display = 'none';
        this.margin.addEventListener('mousedown', (event) => this.onClick(event));
        this.margin.addEventListener('mouseover', (event) => this.setHovered(this.idUnder(event.target)));
        this.margin.addEventListener('mouseout', (event) => {
          if (!(event.relatedTarget instanceof Node) || !this.margin.contains(event.relatedTarget)) {
            this.setHovered(null);
          }
        });
        view.scrollDOM.append(this.margin);
        this.schedule();
      }

      update(update: ViewUpdate): void {
        if (update.docChanged || update.geometryChanged || update.viewportChanged || update.transactions.length > 0) {
          this.schedule();
        }
      }

      destroy(): void {
        this.margin.remove();
      }

      private schedule(): void {
        this.view.requestMeasure({
          key: this,
          read: (view) => {
            const marks = view.state.facet(reviewInlineRoom) ? config.marks(view.state) : null;
            if (marks === null || marks.length === 0) {
              return null;
            }
            const scroller = view.scrollDOM.getBoundingClientRect();
            const line = view.contentDOM.querySelector<HTMLElement>('.cm-line');
            const content = view.contentDOM.getBoundingClientRect();
            const textLeft = line !== null ? line.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(line).paddingLeft || '0') : content.left;
            // In the scroller's own coordinates, which scroll with the text.
            const left = textLeft - scroller.left + view.scrollDOM.scrollLeft - view.scrollDOM.clientLeft - LANE_MARGIN_PX - MARGIN_GAP_PX;
            const top = view.documentTop - scroller.top + view.scrollDOM.scrollTop - view.scrollDOM.clientTop;
            return { left, height: view.contentHeight, measured: measureMarks(view, marks, top) };
          },
          write: (at) => {
            const shown = at !== null;
            if (shown !== this.shown) {
              this.shown = shown;
              this.margin.style.display = shown ? 'block' : 'none';
              if (!shown) {
                this.margin.textContent = '';
                this.drawn = '';
                this.setHovered(null);
              }
            }
            if (at !== null) {
              this.margin.style.left = `${Math.max(0, at.left)}px`;
              this.margin.style.height = `${at.height}px`;
              this.drawn = drawMargin(this.margin, at.measured, this.drawn);
            }
          },
        });
      }

      private idUnder(target: EventTarget | null): string | null {
        return (target instanceof Element ? target.closest<HTMLElement>('[data-review-id]') : null)?.getAttribute('data-review-id') ?? null;
      }

      private onClick(event: MouseEvent): void {
        const id = this.idUnder(event.target);
        if (id === null) {
          return;
        }
        event.preventDefault();
        config.onActivate(id);
      }

      private setHovered(id: string | null): void {
        if (id !== this.hovered) {
          this.hovered = id;
          config.onHover?.(id);
        }
      }
    },
  );
}

/** The bars stand this far left of the text, besides the margin's own 16 px (board H: the bar 38 px left of the text). */
const MARGIN_GAP_PX = 16;

/** The cards in the text and the bars in the left margin; `field` is the state the marks are read from, so the cards follow it. */
export function reviewInline(config: ReviewInlineConfig, field: StateField<unknown>): Extension[] {
  return [EditorView.decorations.compute([reviewInlineRoom, 'doc', field], (state) => cardsOf(state, config)), leftMargin(config), reviewInlineTheme];
}

export const reviewInlineTheme = EditorView.baseTheme({
  // A card in the text: the whole width of the text, under its passage (board H); the host gives it its room.
  '.cm-review-inline': {
    cursor: 'default',
    whiteSpace: 'normal',
  },
  // The left margin: the bars and the dots, beside the text; it lets the pointer through but for them.
  '.cm-review-inline-margin': {
    position: 'absolute',
    top: '0',
    width: `${LANE_MARGIN_PX}px`,
    pointerEvents: 'none',
    zIndex: '1',
  },
  '.cm-review-inline-margin i': { position: 'absolute', pointerEvents: 'auto' },
});
