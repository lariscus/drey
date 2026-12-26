import type { EditorState } from '@codemirror/state';
import type { CellChange, TextSpan } from '../../../../shared/change-blocks';
import { isFormula } from '../table-formula';
import { PROPOSAL, proposalFoot } from './proposal-foot';
import { proposalsIn, type ProposalsConfig, type ShownProposal } from './proposal-state';
import { drawnRow, putCell, putRow } from './table-rows';
import { box, comingWords, inlineInto, OLD, standsApart } from './text';

/**
 * Proposals inside a drawn table: words in a cell, a cell's proposed text under its own, a row or a column in a tint.
 * The reason and the buttons stand in the changed cell when it is wide enough to hold them, else in a row below.
 */

/** A cell with at least this many characters gives the reason and the buttons room. */
const ROOMY_CHARS = 40;

interface Proposed {
  readonly proposal: ShownProposal;
  /** Its places in this table, each with the row it is drawn in now (`null`: a row that would come). */
  readonly places: readonly { readonly place: ShownProposal['places'][number]; readonly row: number | null }[];
  /** Its last place stands here: so do the reason and the buttons. */
  readonly foot: boolean;
}

export interface TableProposals {
  readonly config: ProposalsConfig;
  readonly proposals: readonly Proposed[];
  /** The rows a question is about. */
  readonly asked: readonly { readonly id: string; readonly row: number }[];
  readonly key: string;
}

/** What waits in the table whose lines are `[from, to]`. */
export function tableProposalsAt(state: EditorState, from: number, to: number): TableProposals | null {
  const shown = proposalsIn(state);
  if (shown === null) {
    return null;
  }
  const within = (span: TextSpan, room = 0): boolean => span.from >= from && span.from <= to + room;
  const proposals = shown.proposals.flatMap((proposal): Proposed[] => {
    // A row that would come at the end stands on the line after the table.
    const here = proposal.places.filter(({ table, shown: at }) => table !== null && table.type !== 'whole' && within(at, table.type === 'row' && table.row === null ? 1 : 0));
    const places = here.map((place) => ({ place, row: place.change === 'removed' ? null : drawnRow(state, from, place.shown.from) }));
    return here.length === 0 ? [] : [{ proposal, places, foot: here.includes(proposal.places.at(-1)!) }];
  });
  const asked = shown.questions.filter((question) => within(question)).map((question) => ({ id: question.id, row: drawnRow(state, from, question.from) }));
  if (proposals.length === 0 && asked.length === 0) {
    return null;
  }
  const key = JSON.stringify([proposals.map(({ proposal, places, foot }) => [proposal.id, proposal.reason, proposal.notice, proposal.takes, foot, places.map(({ row }) => row)]), asked]);
  return { config: shown.config, proposals, asked, key };
}

interface Drawn {
  readonly rows: readonly HTMLTableRowElement[];
  readonly cells: readonly (readonly HTMLTableCellElement[])[];
}

/** Runs on the finished table; `rows` and `cells` are the note's own, looked up before anything was put in. */
export function drawTableProposals({ config, proposals, asked }: TableProposals, drawn: Drawn): void {
  for (const { id, row } of asked) {
    name(drawn.rows[row], id);
    drawn.rows[row]?.classList.add('cm-question-row');
  }
  for (const one of proposals) {
    let last: HTMLTableRowElement | undefined;
    for (const { place, row } of one.places) {
      const { table } = place;
      if (table?.type === 'column') {
        drawColumn(drawn, one.proposal.id, place, config);
        last = undefined;
      } else if (table?.type === 'row') {
        last = row === null ? comingRow(drawn, place, last) : drawn.rows[row];
        if (row !== null && place.change === 'inserted') {
          last?.classList.add('cm-proposal-row-gone');
        } else if (row !== null) {
          table.cells.forEach((cell) => drawCell(drawn.cells[row]?.[cell.column ?? -1], cell, config));
        }
        name(last, one.proposal.id);
      }
    }
    if (one.foot) {
      drawFoot(drawn, one, last, config);
    }
  }
}

function name(element: HTMLElement | undefined, id: string): void {
  if (element !== undefined) {
    element.setAttribute(PROPOSAL, [element.getAttribute(PROPOSAL), id].filter((one) => one !== null).join(' '));
  }
}

function drawCell(cell: HTMLTableCellElement | undefined, change: CellChange, { labels }: ProposalsConfig): void {
  // A cell of a column that would come or go is that column's.
  if (cell === undefined || change.beforeColumn === null) {
    return;
  }
  const own = !isFormula(change.now);
  if (change.now === '') {
    cell.append(comingWords(change.before, false, false));
  } else if (change.before === '') {
    cell.append(gone([...cell.childNodes]));
  } else if (own && change.pieces !== null) {
    cell.replaceChildren();
    change.pieces.forEach((piece, index, pieces) => {
      if (piece.kind === 'removed') {
        cell.append(comingWords(piece.text, false, standsApart(pieces, index)));
        return;
      }
      const words = document.createElement('span');
      inlineInto(words, piece.text);
      cell.append(...(piece.kind === 'inserted' ? [gone([...words.childNodes])] : words.childNodes));
    });
  } else {
    const now = box('old', labels.note, true);
    now.body.append(...cell.childNodes);
    const next = box('new', labels.proposed, false);
    inlineInto(next.body, change.before);
    cell.append(now.root, next.root);
    cell.classList.add('cm-change-cell');
  }
}

/** The note's own words, struck: `cm-proposal-gone` says that they still stand in it. */
function gone(nodes: readonly Node[]): HTMLElement {
  const del = document.createElement('del');
  del.className = 'cm-change-del cm-proposal-gone';
  del.append(...nodes);
  return del;
}

function comingRow({ rows, cells }: Drawn, { table }: Proposed['places'][number]['place'], previous: HTMLTableRowElement | undefined): HTMLTableRowElement {
  const element = document.createElement('tr');
  element.className = 'cm-change-row-added';
  element.setAttribute(OLD, '');
  const row = table?.type === 'row' ? table : null;
  for (let column = 0; column < (cells[0]?.length ?? 0); column++) {
    const cell = document.createElement('td');
    inlineInto(cell, row?.cells.find((one) => one.column === column)?.before ?? '');
    element.append(cell);
  }
  // Two rows that would come after the same one stand in their order.
  putRow(rows, previous?.hasAttribute(OLD) === true ? previous : undefined, row?.after ?? 0, element);
  return element;
}

function drawColumn({ rows, cells }: Drawn, id: string, { change, table }: Proposed['places'][number]['place'], { labels }: ProposalsConfig): void {
  name(rows[0], id);
  if (table?.type !== 'column') {
    return;
  }
  if (change === 'removed') {
    cells.forEach((row, index) => putCell(row, table.after, comingCell(index === 0 ? 'th' : 'td', table.cells[index] ?? '')));
    return;
  }
  const at = table.column ?? -1;
  if (change === 'inserted') {
    cells.forEach((row) => row[at]?.classList.add('cm-proposal-col-gone'));
    return;
  }
  const header = cells[0]?.[at];
  if (header !== undefined && table.cells[0] !== undefined && table.cells[0] !== header.textContent) {
    header.replaceChildren(gone([...header.childNodes]), comingWords(table.cells[0], false, true));
    header.title = labels.proposed;
  }
}

function comingCell(tag: 'td' | 'th', text: string): HTMLTableCellElement {
  const cell = document.createElement(tag);
  cell.className = 'cm-change-col-added cm-proposal-col';
  cell.setAttribute(OLD, '');
  inlineInto(cell, text);
  return cell;
}

function drawFoot({ rows, cells }: Drawn, { proposal, places }: Proposed, last: HTMLTableRowElement | undefined, config: ProposalsConfig): void {
  const foot = proposalFoot(proposal, config);
  const { place, row } = places.at(-1)!;
  const changed = place.table?.type === 'row' && place.change === 'changed' ? place.table.cells : [];
  const cell = changed.length === 1 && row !== null ? cells[row]?.[changed[0]!.column ?? -1] : undefined;
  if (cell !== undefined && Math.max(changed[0]!.now.length, changed[0]!.before.length) >= ROOMY_CHARS) {
    cell.append(foot);
    return;
  }
  const element = document.createElement('tr');
  element.className = 'cm-proposal-foot-row';
  element.setAttribute(OLD, '');
  element.setAttribute(PROPOSAL, proposal.id);
  const wide = document.createElement('td');
  wide.colSpan = 1000;
  // The table keeps its width: the words wrap in it instead of making it wider.
  const room = document.createElement('div');
  room.className = 'cm-proposal-foot-room';
  room.append(foot);
  wide.append(room);
  element.append(wide);
  const under = last ?? rows.at(-1);
  putRow(rows, under?.closest('thead') === null ? under : undefined, under === undefined ? 0 : rows.indexOf(under), element);
}
