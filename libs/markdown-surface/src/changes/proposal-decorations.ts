import type { EditorState, Range } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import type { ChangedPlace, TextSpan, WordPiece } from '../../../../shared/change-blocks';
import { tableFormulaMessages } from '../live-preview/table-formula-dom';
import { PROPOSAL, proposalFoot, questionCard } from './proposal-foot';
import { proposalsConfig, proposalsIn, shownProposals, type ProposalsConfig, type ShownProposal, type ShownQuestion } from './proposal-state';
import { drawnAsWidget, drawnBlockAt, drawnBlocks } from './state';
import { blockInto, box, comingWords, OLD, standsApart } from './text';

/**
 * Proposals in the text, drawn like the changes of a request, with the note as the old side: its words are struck or
 * stand in the red box and stay the editor's own lines; what is proposed is drawn beside them. A drawn table does the
 * same inside its widget (`proposal-table.ts`).
 */

class ComingWords extends WidgetType {
  constructor(
    readonly text: string,
    readonly plain: boolean,
    readonly apart: boolean,
  ) {
    super();
  }

  override eq(other: ComingWords): boolean {
    return other.text === this.text && other.plain === this.plain && other.apart === this.apart;
  }

  toDOM(): HTMLElement {
    return comingWords(this.text, this.plain, this.apart);
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

/** A widget between the lines that belongs to one proposal or question; `key` is all that it draws. */
class Between extends WidgetType {
  constructor(
    readonly key: string,
    readonly id: string,
    private readonly parts: (view: EditorView) => readonly HTMLElement[],
  ) {
    super();
  }

  override eq(other: Between): boolean {
    return other.key === this.key;
  }

  toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement('div');
    dom.className = 'cm-change-block cm-proposal-block';
    dom.setAttribute(PROPOSAL, this.id);
    dom.setAttribute(OLD, '');
    dom.append(...this.parts(view));
    return dom;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

const bothOf = ({ from, to }: TextSpan, coming: string, going: string): readonly WordPiece[] => [
  { kind: 'inserted', text: going, from, to },
  { kind: 'removed', text: coming, from: to, to },
];

const goneMark = Decoration.mark({ tagName: 'del', class: 'cm-change-del' });
const askedMark = Decoration.mark({ class: 'cm-question-mark' });

class Drawing {
  readonly ranges: Range<Decoration>[] = [];
  /** The ids and the class of every line that belongs to something: a line can carry two proposals. */
  private readonly lines = new Map<number, { readonly ids: string[]; readonly names: Set<string> }>();
  private readonly source: boolean;

  constructor(
    private readonly state: EditorState,
    private readonly config: ProposalsConfig,
  ) {
    this.source = state.facet(drawnBlocks) === null;
  }

  proposal(proposal: ShownProposal): void {
    proposal.places.forEach((place, index) => {
      const foot = index === proposal.places.length - 1 ? proposal : null;
      if (!this.inDrawnTable(place)) {
        this.place(proposal.id, place, foot);
      }
    });
  }

  question(question: ShownQuestion): void {
    if (!drawnAsWidget(this.state, question)) {
      this.mark(question.id, question, '');
      this.range(askedMark, question);
    }
    const key = JSON.stringify(question.text) + JSON.stringify(question.answers) + question.id;
    this.under(question.to, new Between(key, question.id, () => [questionCard(question, this.config)]), 2);
  }

  finish(): DecorationSet {
    for (const [from, { ids, names }] of this.lines) {
      this.ranges.push(Decoration.line({ class: [...names].join(' '), attributes: { [PROPOSAL]: ids.join(' ') } }).range(from));
    }
    return Decoration.set(this.ranges, true);
  }

  private place(id: string, place: ChangedPlace, foot: ShownProposal | null): void {
    const pieces = this.piecesOf(place);
    if (pieces !== null) {
      this.mark(id, place.shown, '');
      this.words(pieces);
      this.below(id, place, null, foot);
      return;
    }
    if (place.change === 'removed') {
      this.below(id, place, place.old, foot);
      return;
    }
    const drawn = drawnAsWidget(this.state, place.shown);
    if (!drawn) {
      this.mark(id, place.shown, 'cm-proposal-now');
    }
    const label = new Between(`note ${id} ${drawn}`, id, () => {
      const { root } = box('old', this.config.labels.note);
      root.classList.add(drawn ? 'cm-change-box-label' : 'cm-change-box-open');
      return [root];
    });
    const at = this.state.doc.lineAt(place.shown.from).from;
    this.ranges.push(Decoration.widget({ widget: label, block: true, side: -1 }).range(at));
    this.below(id, place, place.change === 'changed' ? place.old : null, foot);
  }

  /** The words of a place that is shown word by word; `null`: whole blocks stand above each other. */
  private piecesOf({ change, pieces, table, undo }: ChangedPlace): readonly WordPiece[] | null {
    // The table's own source: a cell with other words stands in full, what goes before what comes; a column in every line.
    if (table?.type === 'column') {
      return undo.flatMap((edit) => bothOf(edit, edit.insert, this.state.sliceDoc(edit.from, edit.to)));
    }
    return table?.type === 'row' && change === 'changed' ? table.cells.flatMap((cell) => cell.pieces ?? bothOf(cell, cell.before, cell.now)) : pieces;
  }

  private words(pieces: readonly WordPiece[]): void {
    pieces.forEach((piece, index) => {
      if (piece.kind === 'inserted') {
        this.range(goneMark, piece);
      } else if (piece.kind === 'removed' && piece.text !== '') {
        this.ranges.push(Decoration.widget({ widget: new ComingWords(piece.text, this.source, standsApart(pieces, index)), side: 1 }).range(piece.from));
      }
    });
  }

  /** What is proposed as a whole block, and the foot, in one widget under the place. */
  private below(id: string, { block, change, shown, table }: ChangedPlace, coming: string | null, foot: ShownProposal | null): void {
    if (coming === null && foot === null) {
      return;
    }
    const plain = this.source || table !== null && table.type !== 'whole';
    const key = JSON.stringify([id, block, coming, plain, foot === null ? null : [foot.reason, foot.notice, foot.takes]]);
    const widget = new Between(key, id, (view) => {
      const parts: HTMLElement[] = [];
      if (coming !== null) {
        const next = box('new', this.config.labels.proposed, false);
        blockInto(next.body, coming, block, plain, view.state.facet(tableFormulaMessages));
        parts.push(next.root);
      }
      if (foot !== null) {
        const element = proposalFoot(foot, this.config);
        element.classList.toggle('cm-proposal-foot-in', coming !== null || change === 'inserted');
        parts.push(element);
      }
      return parts;
    });
    const line = this.state.doc.lineAt(shown.from);
    if (change === 'removed' && shown.from === line.from && line.length > 0) {
      this.ranges.push(Decoration.widget({ widget, block: true, side: -1 }).range(line.from));
    } else {
      this.under(shown.to, widget, 1);
    }
  }

  private under(at: number, widget: WidgetType, side: number): void {
    const end = drawnBlockAt(this.state, { from: at, to: at })?.to ?? at;
    this.ranges.push(Decoration.widget({ widget, block: true, side }).range(this.state.doc.lineAt(end).to));
  }

  /** A row or a column of a table that is drawn stands in it. */
  private inDrawnTable({ shown, table }: ChangedPlace): boolean {
    if (table === null || table.type === 'whole') {
      return false;
    }
    const at = Math.max(0, shown.from - 1);
    return drawnAsWidget(this.state, shown) || (table.type === 'row' && table.row === null && drawnAsWidget(this.state, { from: at, to: at }));
  }

  private mark(id: string, { from, to }: TextSpan, name: string): void {
    const { doc } = this.state;
    const last = doc.lineAt(to).number;
    for (let n = doc.lineAt(from).number; n <= last; n++) {
      const at = doc.line(n).from;
      const line = this.lines.get(at) ?? { ids: [], names: new Set() };
      line.ids.push(id);
      if (name !== '') {
        line.names.add(name);
        if (n === last) {
          line.names.add(`${name}-last`);
        }
      }
      this.lines.set(at, line);
    }
  }

  private range(mark: Decoration, { from, to }: TextSpan): void {
    if (to > from) {
      this.ranges.push(mark.range(from, to));
    }
  }
}

function drawingOf(state: EditorState): DecorationSet {
  const shown = proposalsIn(state);
  if (shown === null) {
    return Decoration.none;
  }
  const drawing = new Drawing(state, shown.config);
  shown.proposals.forEach((proposal) => drawing.proposal(proposal));
  shown.questions.forEach((question) => drawing.question(question));
  return drawing.finish();
}

export const proposalDecorations = EditorView.decorations.compute(['doc', shownProposals, drawnBlocks, proposalsConfig], drawingOf);
