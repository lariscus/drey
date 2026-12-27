import type { EditorState, Extension } from '@codemirror/state';
import { type EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import type { ChangedPlace } from '../../../../shared/change-blocks';
import { TABLE_WIDTH_EVENT } from '../live-preview/table-width-view';
import { drawnTables, type Extent, extentAt, LINE_END_PX, placeExtents, reachAt, textEdges } from './extents';
import { changesConfig, shownChanges, visiblePlaces, type ChangesConfig, type ChangesMode } from './state';
import { changeIcon } from './text';

/**
 * Beside the text: a bar at every place, in *Changes* a plus or a minus where a whole block or row came or went, and
 * at the right the button that takes the one place back. It lies over the scroller and takes no room, so nothing in
 * the text moves for it; only the places the editor has drawn have their marks.
 */

/** The bar's and the sign's left edge from the text's, the button's size and its distance from the text (the approved picture). */
export const BAR_X = -26;
const SIGN_X = -27;
const BUTTON_PX = 28;
const BUTTON_GAP_PX = 20;
/** A narrow window leaves the text's own 24 px margin: the button is as wide as that, so no line breaks anew for it. */
const BUTTON_NARROW_PX = 24;
const BUTTON_GAP_NARROW_PX = 1;
/** The bar ends this far inside its place, so two places under each other stay two. */
export const BAR_INSET_PX = 3;

interface Measured {
  readonly mode: ChangesMode;
  readonly places: readonly PlacedAt[];
}

/** Where a place's marks stand: beside the text, or beside a table that reaches further. */
interface PlacedAt extends Extent {
  readonly place: ChangedPlace;
  readonly left: number;
  readonly right: number;
  /** The button's width. */
  readonly button: number;
}

function measure(view: EditorView): Measured | null {
  const shown = view.state.field(shownChanges, false) ?? null;
  if (shown === null) {
    return null;
  }
  const { y, textLeft, textRight } = textEdges(view);
  const drawn = placeExtents(view);
  const tables = drawnTables(view);
  const places = visiblePlaces(shown).flatMap((place) => {
    const at = drawn.get(place.id) ?? extentAt(view, place);
    if (at === null) {
      return [];
    }
    const reach = reachAt(view, place, tables);
    // A table has no padding of a line's end: beyond the text its own box is the edge.
    const right = textRight + (reach.right > 0 ? reach.right + LINE_END_PX : 0);
    const roomy = view.scrollDOM.clientWidth - right >= BUTTON_GAP_PX + BUTTON_PX;
    return [
      {
        place,
        top: Math.round(at.top + y),
        bottom: Math.round(at.bottom + y),
        line: Math.round(at.line + y),
        left: Math.round(textLeft - reach.left),
        right: right + (roomy ? BUTTON_GAP_PX : BUTTON_GAP_NARROW_PX),
        button: roomy ? BUTTON_PX : BUTTON_NARROW_PX,
      },
    ];
  });
  return { mode: shown.mode, places };
}

/** Two buttons can stand beside one header row, so a column's own says which one it is about. */
function columnOf({ table, old, shown }: ChangedPlace, state: EditorState): string | null {
  return table?.type === 'column' ? old || state.sliceDoc(shown.from, shown.to) : null;
}

/** The marks of one place; the elements stay while the place does, so a focused button keeps the focus. */
class Marks {
  readonly bar = document.createElement('i');
  readonly sign = document.createElement('i');
  readonly button = document.createElement('button');
  private signed = '';

  constructor(place: ChangedPlace, config: ChangesConfig, state: EditorState) {
    this.bar.className = 'cm-change-bar';
    this.bar.setAttribute('aria-hidden', 'true');
    this.sign.setAttribute('role', 'img');
    this.button.type = 'button';
    this.button.className = 'cm-change-undo';
    this.button.title = config.labels.undo(columnOf(place, state));
    this.button.setAttribute('aria-label', this.button.title);
    this.button.innerHTML = changeIcon('undo');
    for (const element of [this.bar, this.sign, this.button]) {
      element.dataset['changeMark'] = place.id;
    }
  }

  /** `free`: the button may not start above this. Returns where the next one may. */
  draw(at: PlacedAt, mode: ChangesMode, labels: ChangesConfig['labels'], free: number): number {
    const both = mode === 'changes';
    const { place } = at;
    // A column has its sign in its header: beside the table it would say the header row is new.
    const sign = both && place.table?.type !== 'column' && place.change !== 'changed' ? (place.change === 'inserted' ? 'plus' : 'minus') : '';
    this.bar.hidden = sign !== '';
    this.bar.style.transform = `translate(${at.left + BAR_X}px, ${at.top + BAR_INSET_PX}px)`;
    this.bar.style.height = `${Math.max(BAR_INSET_PX, at.bottom - at.top - 2 * BAR_INSET_PX)}px`;
    this.sign.hidden = sign === '';
    if (sign !== '' && sign !== this.signed) {
      this.signed = sign;
      this.sign.className = `cm-change-sign cm-change-sign-${sign}`;
      this.sign.innerHTML = changeIcon(sign);
      this.sign.setAttribute('aria-label', sign === 'plus' ? labels.added : labels.removed);
    }
    this.sign.style.transform = `translate(${at.left + SIGN_X}px, ${at.line - 8}px)`;
    this.button.hidden = !both;
    const top = Math.max(free, at.top);
    this.button.style.width = `${at.button}px`;
    this.button.style.transform = `translate(${at.right}px, ${top}px)`;
    return top + BUTTON_PX;
  }
}

class ChangesMargin {
  private readonly dom = document.createElement('div');
  private readonly marks = new Map<string, Marks>();

  constructor(private readonly view: EditorView) {
    this.dom.className = 'cm-changes-margin';
    // The caret stays where it is while he takes places back with the mouse.
    this.dom.addEventListener('mousedown', (event) => event.preventDefault());
    this.dom.addEventListener('click', (event) => {
      const id = event.target instanceof Element ? event.target.closest<HTMLElement>('.cm-change-undo')?.dataset['changeMark'] : undefined;
      if (id !== undefined) {
        view.state.facet(changesConfig)?.onUndo(id);
      }
    });
    view.contentDOM.addEventListener(TABLE_WIDTH_EVENT, this.schedule);
    view.scrollDOM.append(this.dom);
    this.schedule();
  }

  update(update: ViewUpdate): void {
    if (update.docChanged || update.geometryChanged || update.viewportChanged || update.transactions.length > 0) {
      this.schedule();
    }
  }

  destroy(): void {
    this.view.contentDOM.removeEventListener(TABLE_WIDTH_EVENT, this.schedule);
    this.dom.remove();
  }

  private readonly schedule = (): void => {
    this.view.requestMeasure({ key: this, read: measure, write: (measured) => this.write(measured) });
  };

  private write(measured: Measured | null): void {
    const config = this.view.state.facet(changesConfig);
    const places = measured === null || config === null ? [] : measured.places;
    const focused = this.dom.contains(document.activeElement) ? [...this.marks.values()].findIndex(({ button }) => button === document.activeElement) : -1;
    const kept = new Set(places.map(({ place }) => place.id));
    for (const [id, marks] of this.marks) {
      if (!kept.has(id)) {
        marks.bar.remove();
        marks.sign.remove();
        marks.button.remove();
        this.marks.delete(id);
      }
    }
    if (measured === null || config === null) {
      return;
    }
    let free = 0;
    let previous: Element | null = null;
    for (const at of places) {
      const marks = this.marks.get(at.place.id) ?? new Marks(at.place, config, this.view.state);
      this.marks.set(at.place.id, marks);
      free = marks.draw(at, measured.mode, config.labels, free);
      for (const element of [marks.bar, marks.sign, marks.button]) {
        const next: ChildNode | null = previous === null ? this.dom.firstChild : previous.nextSibling;
        if (next !== element) {
          this.dom.insertBefore(element, next);
        }
        previous = element;
      }
    }
    this.keepFocus(focused);
  }

  /** The button he pressed goes with its place: the next one takes the focus, so the keyboard stays in the row. */
  private keepFocus(index: number): void {
    if (index < 0 || this.dom.contains(document.activeElement)) {
      return;
    }
    const buttons = [...this.dom.querySelectorAll<HTMLElement>('.cm-change-undo:not([hidden])')];
    (buttons[Math.min(index, buttons.length - 1)] ?? this.view.contentDOM).focus({ preventScroll: true });
  }
}

export const changesMargin: Extension = ViewPlugin.fromClass(ChangesMargin);
