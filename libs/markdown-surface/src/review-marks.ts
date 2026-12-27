/**
 * Comment highlights on the one CodeMirror surface (ADR-0113): the
 * passages a note's comments point at, drawn as marks that move with every
 * edit, the active one stronger; a click on a mark activates its comment.
 * Commenting on a selection is the host's (*Comment* in the context menu and
 * Ctrl+Alt+M, req-440). Framework-free: the host feeds the marks in with
 * {@link setReviewMarks} and hears about clicks and moved marks through
 * {@link ReviewMarksConfig}.
 *
 * req-831 adds how the text shows them, {@link ReviewMarkup}: *Simple markup*, the
 * default, reads as the note would with every open change accepted — a bar per changed line and a dot per comment
 * stand in the {@link reviewLane} — and marks a change only while its card is the active one; *All markup* is the
 * drawing of req-654; *Hidden* shows nothing.
 *
 * req-832: where the column has no room for the lane, the cards stand in the text ({@link reviewInline}); the
 * per-change toolbar that floated in the text is gone — the card holds the actions everywhere.
 */
import { type ChangeDesc, Extension, type EditorState, type Range, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { reviewLane, reviewLaneRoom, reviewLaneTheme, type ReviewLaneConfig } from './review-lane';
import { reviewInline, type ReviewInlineConfig } from './review-inline';
import { reviewRuler, reviewRulerTheme } from './review-ruler';

/** How the text shows a note's comments and changes (req-831, board E — Word's Simple Markup, All Markup and No Markup). */
export type ReviewMarkup = 'simple' | 'all' | 'hidden';

/** One highlighted passage. `insert`: a suggestion that adds text after `to` (req-404). */
export interface ReviewMark {
  readonly id: string;
  readonly from: number;
  readonly to: number;
  readonly kind: 'comment' | 'suggestion';
  /** A suggestion's new text, drawn after the passage (deleted passage struck, new text inserted). */
  readonly proposed?: string;
  readonly insert?: boolean;
  /** req-654: drawn as a tracked change (inserted underlined, deleted struck) and ticked on the marker strip. */
  readonly tracked?: boolean;
  /**
   * req-831: a settled thread (accepted, rejected, resolved) while the host shows resolved ones — no mark in the
   * text, a card at its place in the lane.
   */
  readonly settled?: boolean;
  /** The text itself shows it (`changes/proposals.ts`): it has its tick on the marker strip, and no card and no mark here. */
  readonly inText?: boolean;
}

export interface ReviewMarksConfig {
  /** A mark was clicked. */
  onActivate(id: string): void;
  /** The marks after an edit moved them; `changes` is the edit, for positions the host holds outside the marks. */
  onMapped(view: EditorView, marks: readonly ReviewMark[], changes: ChangeDesc): void;
  /** The view came up (or a fresh state was loaded into it); returns its detach. */
  attach(view: EditorView): () => void;
  /** req-831: the lane beside the text, where the cards stand; absent, no lane. */
  readonly lane?: Omit<ReviewLaneConfig, 'marks' | 'shown' | 'onActivate'>;
  /** req-832: the cards in the text, where the column has no room for the lane; absent, none. */
  readonly inline?: Omit<ReviewInlineConfig, 'marks' | 'onActivate'>;
}

/** Replaces the marks of the view's document. */
export const setReviewMarks = StateEffect.define<readonly ReviewMark[]>();
/** Makes one mark the active one (`null`: none). */
export const setActiveReviewMark = StateEffect.define<string | null>();
/** Marks the thread whose card the pointer rests on (`null`: none). Its look never moves a line: the pointer crosses cards on its way. */
export const setHoveredReviewMark = StateEffect.define<string | null>();
/** Sets how the text shows its comments and changes (req-831). */
export const setReviewMarkup = StateEffect.define<ReviewMarkup>();

export interface ReviewMarksState {
  readonly marks: readonly ReviewMark[];
  readonly active: string | null;
  readonly hovered: string | null;
  readonly markup: ReviewMarkup;
}

/** The state before any mark: Simple markup, nothing active. */
const NO_MARKS: ReviewMarksState = { marks: [], active: null, hovered: null, markup: 'simple' };

/** Whether the lane stands in `state`: the column has room (`reviewLaneRoom`), a thread or a composer is open or shown, and the markup is not hidden. */
export const laneShownIn = (state: EditorState): boolean => {
  const marks = state.field(reviewMarksField, false);
  return state.facet(reviewLaneRoom) && marks !== undefined && marks.markup !== 'hidden' && marks.marks.some((mark) => mark.inText !== true);
};

/** The marks as they are now — mapped through every edit since they were set. */
export const reviewMarksField = StateField.define<ReviewMarksState>({
  create: () => NO_MARKS,
  update(value, tr) {
    let { marks, active, hovered, markup } = value;
    if (tr.docChanged) {
      marks = marks.map((mark) => {
        const from = tr.changes.mapPos(mark.from, 1);
        const to = Math.max(from, tr.changes.mapPos(mark.to, -1));
        return from === mark.from && to === mark.to ? mark : { ...mark, from, to };
      });
    }
    for (const effect of tr.effects) {
      if (effect.is(setReviewMarks)) {
        // A mark past the end belongs to another text; kept, it would make the next edit throw while it is mapped.
        const end = tr.newDoc.length;
        marks = effect.value.every((mark) => mark.to <= end) ? effect.value : effect.value.filter((mark) => mark.to <= end);
      } else if (effect.is(setActiveReviewMark)) {
        active = effect.value;
      } else if (effect.is(setHoveredReviewMark)) {
        hovered = effect.value;
      } else if (effect.is(setReviewMarkup)) {
        markup = effect.value;
      }
    }
    const same = marks === value.marks && active === value.active && hovered === value.hovered && markup === value.markup;
    return same ? value : { marks, active, hovered, markup };
  },
  provide: (field) => [
    EditorView.decorations.from(field, decorationsOf),
    // The lane's room for the marker strip (review-ruler.ts draws into it; the lane keeps it when the strip hides).
    EditorView.editorAttributes.computeN([reviewLaneRoom, field], (state) => (laneShownIn(state) ? [LANE_ATTRS] : [])),
  ],
});

const LANE_ATTRS = { 'data-review-lane': 'on' };

class ProposedWidget extends WidgetType {
  constructor(
    private readonly text: string,
    private readonly id: string,
    private readonly className: string,
  ) {
    super();
  }

  override eq(other: ProposedWidget): boolean {
    return other.text === this.text && other.id === this.id && other.className === this.className;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = this.className;
    span.textContent = this.text;
    span.dataset['reviewId'] = this.id;
    return span;
  }
}

/** A passage replaced by its new text, as Simple markup shows a change that is not the active one. */
class AcceptedWidget extends WidgetType {
  constructor(
    private readonly text: string,
    private readonly id: string,
    private readonly className: string,
  ) {
    super();
  }

  override eq(other: AcceptedWidget): boolean {
    return other.text === this.text && other.id === this.id && other.className === this.className;
  }

  /** CodeMirror leaves a widget's events alone by default; a click on the text a change puts in is a click on the change. */
  override ignoreEvent(event: Event): boolean {
    return event.type !== 'mousedown';
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = this.className;
    span.textContent = this.text;
    span.dataset['reviewId'] = this.id;
    return span;
  }
}

function decorationsOf(state: ReviewMarksState): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const simple = state.markup === 'simple';
  for (const mark of state.marks) {
    if (state.markup === 'hidden' || mark.settled === true || mark.inText === true) {
      continue;
    }
    const active = mark.id === state.active;
    const hovered = mark.id === state.hovered;
    const on = active || hovered ? ' cm-review-active' : '';
    const attributes = { 'data-review-id': mark.id };
    if (mark.kind === 'comment') {
      if (mark.to > mark.from) {
        // Simple markup: a comment is a hairline and a dot; the passage takes the fill only while its card is active.
        ranges.push(Decoration.mark({ class: `cm-review-mark${simple ? ' cm-review-simple' : ''}${on}`, attributes }).range(mark.from, mark.to));
      }
      continue;
    }
    const tracked = mark.tracked === true ? ' cm-review-tracked' : '';
    const proposed = mark.proposed ?? '';
    const replaces = mark.to > mark.from && mark.insert !== true;
    // Simple markup: the text reads as it would be with the change accepted, until its card is the active one. The
    // pointer on the card only frames the new words: the old ones beside them would move every line below.
    const accepted = simple && !active;
    const acceptedClass = `cm-review-accepted${hovered ? ' cm-review-hovered' : ''}`;
    if (replaces) {
      ranges.push(
        accepted
          ? Decoration.replace(proposed === '' ? {} : { widget: new AcceptedWidget(proposed, mark.id, acceptedClass) }).range(mark.from, mark.to)
          : Decoration.mark({ class: `cm-review-delete${tracked}${on}`, attributes }).range(mark.from, mark.to),
      );
    }
    if (proposed !== '' && !(accepted && replaces)) {
      // A tracked insertion shows exactly what goes in; req-404's card-style one keeps its leading space.
      const text = mark.insert === true && mark.tracked !== true ? ` ${proposed}` : proposed;
      const widget = new ProposedWidget(text, mark.id, accepted ? `cm-review-insert ${acceptedClass}` : `cm-review-insert${tracked}${on}`);
      ranges.push(Decoration.widget({ widget, side: 1 }).range(mark.to));
    }
  }
  return Decoration.set(ranges, true);
}

/** The passages Simple markup replaces with their new text: deleted as a whole, never in part, so the text he reads stays whole. */
function acceptedRanges(state: ReviewMarksState): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  if (state.markup === 'simple') {
    for (const mark of state.marks) {
      if (mark.kind === 'suggestion' && mark.settled !== true && mark.inText !== true && mark.id !== state.active && mark.to > mark.from && mark.insert !== true) {
        ranges.push(Decoration.mark({}).range(mark.from, mark.to));
      }
    }
  }
  return Decoration.set(ranges, true);
}

export function reviewMarks(config: ReviewMarksConfig): Extension {
  const host = ViewPlugin.fromClass(
    class {
      private readonly detach: () => void;
      constructor(view: EditorView) {
        this.detach = config.attach(view);
      }
      update(update: ViewUpdate): void {
        if (update.docChanged) {
          config.onMapped(update.view, update.state.field(reviewMarksField).marks, update.changes);
        }
      }
      destroy(): void {
        this.detach();
      }
    },
    {
      eventHandlers: {
        mousedown(event) {
          const target = (event.target as HTMLElement | null)?.closest('[data-review-id]');
          const id = target?.getAttribute('data-review-id');
          if (id !== null && id !== undefined) {
            config.onActivate(id);
          }
          return false;
        },
      },
    },
  );
  const stateOf = (state: EditorView['state']): ReviewMarksState | undefined => state.field(reviewMarksField, false);
  const marksOf = (view: EditorView): readonly ReviewMark[] => stateOf(view.state)?.marks ?? [];
  const carded = (marks: readonly ReviewMark[]): readonly ReviewMark[] => marks.filter((mark) => mark.inText !== true);
  return [
    reviewMarksField,
    host,
    reviewTheme,
    // The passages Simple markup shows as accepted go as a whole: Backspace at the edge of one never eats a hidden character.
    EditorView.atomicRanges.of((view) => acceptedRanges(stateOf(view.state) ?? NO_MARKS)),
    reviewRuler({ marks: marksOf, onActivate: (id) => config.onActivate(id) }),
    reviewRulerTheme,
    reviewLaneTheme,
    ...(config.lane !== undefined ? reviewLane({ ...config.lane, marks: (view) => carded(marksOf(view)), shown: (view) => laneShownIn(view.state), onActivate: (id) => config.onActivate(id) }) : []),
    ...(config.inline !== undefined
      ? reviewInline(
          {
            ...config.inline,
            marks: (state) => {
              const marks = stateOf(state);
              return marks === undefined || marks.markup === 'hidden' || laneShownIn(state) ? null : carded(marks.marks);
            },
            onActivate: (id) => config.onActivate(id),
          },
          reviewMarksField as StateField<unknown>,
        )
      : []),
  ];
}

const reviewTheme = EditorView.baseTheme({
  '.cm-review-mark': {
    backgroundColor: 'var(--comment-highlight, rgba(242, 207, 174, 0.24))',
    borderRadius: '2px',
  },
  // req-831 (board E): no fill on a commented passage in Simple markup — a hairline, and a dot in the lane.
  '.cm-review-mark.cm-review-simple': {
    backgroundColor: 'transparent',
    textDecoration: 'underline',
    textDecorationColor: 'var(--comment-line, color-mix(in srgb, #f2cfae 70%, #0f1012))',
    textDecorationThickness: '1.5px',
    textUnderlineOffset: '4px',
  },
  '.cm-review-mark.cm-review-active': {
    backgroundColor: 'var(--accent-peach, #f2cfae)',
    color: 'var(--on-pastel, #101113)',
    textDecorationColor: 'transparent',
  },
  '.cm-review-delete': {
    color: 'var(--status-deleted, #e48781)',
    textDecoration: 'line-through',
  },
  '.cm-review-insert': {
    color: 'var(--accent-mint, #bfe3cd)',
    textDecoration: 'underline dashed',
    textUnderlineOffset: '4px',
  },
  // req-831: the new text as Simple markup shows it — plain, as it will read once accepted.
  '.cm-review-accepted': {
    color: 'inherit',
    textDecoration: 'none',
  },
  '.cm-review-delete.cm-review-tracked': { color: 'var(--danger, #e48781)' },
  '.cm-review-insert.cm-review-tracked': {
    color: 'var(--success, #6cc581)',
    textDecoration: 'underline dotted var(--success, #6cc581)',
    textUnderlineOffset: '4px',
  },
  '.cm-review-insert.cm-review-active, .cm-review-accepted.cm-review-hovered': {
    outline: '1px solid var(--accent)',
    outlineOffset: '1px',
    borderRadius: '2px',
  },
  '.cm-review-delete.cm-review-active, .cm-review-active + .cm-review-insert': {
    outline: '1px solid var(--accent)',
    outlineOffset: '1px',
    borderRadius: '2px',
  },
});
