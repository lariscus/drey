import type { EditorState, Range, Text } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import type { ChangedPlace, TextSpan } from '../../../../shared/change-blocks';
import { tableFormulaMessages } from '../live-preview/table-formula-dom';
import { meetsProposal, shownProposals } from './proposal-state';
import { changesConfig, type ChangesLabels, drawnAsWidget, drawnBlocks, shownChanges, visiblePlaces, type ShownChanges } from './state';
import { blockInto, box, cameAfter, goneWords, OLD } from './text';

/**
 * Old and new in the text itself. The words of now stay the editor's own lines, so they stay editable; what was there
 * before is drawn between them by widgets. A drawn table does the same inside its widget (`table-dom.ts`).
 */

class GoneWords extends WidgetType {
  constructor(
    readonly text: string,
    readonly plain: boolean,
    /** The new words right after it. */
    readonly next: string,
  ) {
    super();
  }

  override eq(other: GoneWords): boolean {
    return other.text === this.text && other.plain === this.plain && other.next === this.next;
  }

  toDOM(): HTMLElement {
    return goneWords(this.text, this.plain, this.next);
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

/** What the old block's widget puts under the old text. */
type Under = 'lines' | 'nothing' | 'drawn' | 'text';

/** The old text of a place above what stands there now; with nothing under it, a removed block. */
class OldBlock extends WidgetType {
  constructor(
    readonly place: ChangedPlace,
    readonly under: Under,
    readonly now: string,
    readonly labels: ChangesLabels,
    readonly source: boolean,
  ) {
    super();
  }

  override eq(other: OldBlock): boolean {
    return other.place.id === this.place.id && other.under === this.under && other.now === this.now && other.source === this.source;
  }

  override ignoreEvent(): boolean {
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const { block, old, id } = this.place;
    const messages = view.state.facet(tableFormulaMessages);
    const dom = document.createElement('div');
    dom.className = `cm-change-block cm-change-of-${block}`;
    dom.dataset['change'] = id;
    if (this.under === 'nothing') {
      const gone = document.createElement('div');
      gone.className = 'cm-change-gone';
      gone.setAttribute(OLD, '');
      blockInto(gone, old, block, this.source, messages);
      dom.append(gone);
      return dom;
    }
    const before = box('old', this.labels.before);
    blockInto(before.body, old, block, this.source, messages);
    const now = box('new', this.labels.now);
    if (this.under === 'text') {
      blockInto(now.body, this.now, block, this.source, messages);
    } else {
      now.root.classList.add(this.under === 'lines' ? 'cm-change-box-open' : 'cm-change-box-label');
    }
    dom.append(before.root, now.root);
    return dom;
  }
}

const insMark = Decoration.mark({ tagName: 'ins', class: 'cm-change-ins' });

/** A row or a column: the rest of the table is as it was. */
function inTable({ table }: ChangedPlace): boolean {
  return table !== null && table.type !== 'whole';
}

/** The class of a place's lines: all of them new, or new under their old text. */
function tintOf(place: ChangedPlace, folded: boolean): string {
  if (place.change === 'inserted') {
    return place.table?.type === 'column' ? '' : 'cm-change-added';
  }
  return place.pieces === null && !inTable(place) && !folded ? 'cm-change-now' : '';
}

class Drawing {
  readonly ranges: Range<Decoration>[] = [];
  private readonly doc: Text;
  private readonly source: boolean;

  constructor(
    private readonly state: EditorState,
    private readonly shown: ShownChanges,
    private readonly labels: ChangesLabels,
  ) {
    this.doc = state.doc;
    this.source = state.facet(drawnBlocks) === null;
  }

  place(place: ChangedPlace): void {
    const both = this.shown.mode === 'changes' && !(place.change === 'changed' && meetsProposal(this.state, place));
    if (both && place.table?.type === 'column' && !drawnAsWidget(this.state, place.shown)) {
      this.column(place);
    }
    if (place.change === 'removed') {
      if (both && place.kind !== 'column' && !this.insideDrawnTable(place)) {
        this.old(place, 'nothing');
      }
      return;
    }
    // The surface may show the frontmatter folded away: then both texts stand above it.
    const folded = place.block === 'frontmatter' && !this.source;
    const drawn = drawnAsWidget(this.state, place.shown);
    if (!drawn) {
      this.lines(place, both ? tintOf(place, folded) : '');
    }
    if (both && place.change === 'changed') {
      this.changed(place, drawn, folded);
    }
  }

  private changed(place: ChangedPlace, drawn: boolean, folded: boolean): void {
    if (folded) {
      this.old(place, 'text');
    } else if (inTable(place)) {
      if (!drawn) {
        this.words(place);
      }
    } else if (drawn) {
      // A drawn table wears the tint itself; beside a diagram or a formula stands the label alone.
      this.old(place, place.block === 'table' ? 'lines' : 'drawn');
    } else if (place.pieces === null) {
      this.old(place, 'lines');
    } else {
      this.words(place);
    }
  }

  /** A row that is gone stands in the drawn table, not above or under it. */
  private insideDrawnTable(place: ChangedPlace): boolean {
    if (place.table?.type !== 'row') {
      return false;
    }
    const at = Math.max(0, place.shown.from - 1);
    return drawnAsWidget(this.state, { from: at, to: at }) || drawnAsWidget(this.state, place.shown);
  }

  private old(place: ChangedPlace, under: Under): void {
    const line = this.doc.lineAt(place.shown.from);
    const above = place.shown.from === line.from;
    const widget = new OldBlock(place, under, under === 'text' ? this.state.sliceDoc(place.shown.from, place.shown.to) : '', this.labels, this.source || inTable(place));
    this.ranges.push(Decoration.widget({ widget, block: true, side: above ? -1 : 1 }).range(above ? line.from : line.to));
  }

  private lines({ id, shown }: ChangedPlace, name: string): void {
    const first = this.doc.lineAt(shown.from).number;
    const last = this.doc.lineAt(shown.to).number;
    for (let n = first; n <= last; n++) {
      const end = name !== '' && n === last ? ` ${name}-last` : '';
      this.ranges.push(Decoration.line({ class: `${name}${end}`, attributes: { 'data-change': id } }).range(this.doc.line(n).from));
    }
  }

  private words(place: ChangedPlace): void {
    if (place.pieces !== null) {
      this.pieces(place.pieces);
    }
    if (place.table?.type !== 'row') {
      return;
    }
    // The table's own source: its cells word by word, a cell with other words as a whole.
    for (const cell of place.table.cells) {
      if (cell.pieces !== null) {
        this.pieces(cell.pieces);
      } else if (cell.column !== null) {
        this.gone(cell.before, cell.from, cell.now);
        this.came(cell);
      }
    }
  }

  /** A column in the table's own source stands in every line: its cells before and now are what its way back writes. */
  private column({ change, undo }: ChangedPlace): void {
    for (const { from, to, insert } of undo) {
      const now = this.state.sliceDoc(from, to);
      const start = from + now.length - now.trimStart().length;
      if (change !== 'inserted') {
        this.gone(insert.trim(), start, now.trim());
      }
      if (change !== 'removed') {
        this.came({ from: start, to: from + now.trimEnd().length });
      }
    }
  }

  private pieces(pieces: NonNullable<ChangedPlace['pieces']>): void {
    for (const [index, piece] of pieces.entries()) {
      if (piece.kind === 'removed') {
        this.gone(piece.text, piece.from, cameAfter(pieces, index));
      } else if (piece.kind === 'inserted') {
        this.came(piece);
      }
    }
  }

  private gone(text: string, at: number, next: string): void {
    if (text !== '') {
      this.ranges.push(Decoration.widget({ widget: new GoneWords(text, this.source, next), side: -1 }).range(at));
    }
  }

  private came({ from, to }: TextSpan): void {
    if (to > from) {
      this.ranges.push(insMark.range(from, to));
    }
  }
}

function drawingOf(state: EditorState): DecorationSet {
  const shown = state.field(shownChanges, false) ?? null;
  const config = state.facet(changesConfig);
  if (shown === null || config === null) {
    return Decoration.none;
  }
  const drawing = new Drawing(state, shown, config.labels);
  for (const place of visiblePlaces(shown)) {
    drawing.place(place);
  }
  return Decoration.set(drawing.ranges, true);
}

export const changeDecorations = EditorView.decorations.compute(['doc', shownChanges, shownProposals, drawnBlocks, changesConfig], drawingOf);
