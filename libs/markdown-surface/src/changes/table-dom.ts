import { isFormula } from '../table-formula';
import { renderedCells, renderedRows } from '../live-preview/table-cell-dom';
import type { ShownCell, ShownColumn, ShownRow, TableChanges } from './table-changes';
import { box, changeIcon, goneWords, inlineInto, OLD, piecesInto } from './text';

/**
 * Old and new inside a drawn table: words in a cell, a cell's old text above its new one, a new row or column in a
 * tint, a removed one in another. Runs on the finished table, after its formulas. In *Result* only the places are
 * named (`data-change`), for the bars beside them.
 */
export function drawTableChanges(widget: HTMLElement, changes: TableChanges): void {
  const rows = renderedRows(widget);
  if (changes.whole !== null) {
    widget.dataset['change'] = changes.whole.id;
  }
  // The place of a cell is looked up before anything is put in: a column put in moves what follows.
  const cells = rows.map(renderedCells);
  for (const row of changes.rows) {
    name(row.row === null ? undefined : rows[row.row], row.id);
  }
  for (const column of changes.columns) {
    name(rows[0], column.id);
  }
  if (changes.mode === 'result') {
    return;
  }
  if (changes.whole !== null) {
    widget.classList.add(changes.whole.change === 'inserted' ? 'cm-change-table-added' : 'cm-change-table-now');
  }
  for (const row of changes.rows) {
    if (row.change === 'inserted' && row.row !== null) {
      rows[row.row]?.classList.add('cm-change-row-added');
    } else if (row.change === 'changed' && row.row !== null) {
      drawCells(cells[row.row] ?? [], row, changes);
    }
  }
  const gone = removedRows(rows, changes.rows, cells[0]?.length ?? 0);
  for (const column of changes.columns) {
    drawColumn(column, cells, gone, changes);
  }
}

/** The names of the places an element stands for. */
function name(element: HTMLElement | undefined, id: string): void {
  if (element !== undefined) {
    element.dataset['change'] = element.dataset['change'] === undefined ? id : `${element.dataset['change']} ${id}`;
  }
}

function drawCells(cells: readonly HTMLTableCellElement[], row: ShownRow, { config }: TableChanges): void {
  for (const shown of row.cells) {
    // A cell of a new or a removed column is that column's place.
    const { column, beforeColumn } = shown.change;
    const cell = column === null || beforeColumn === null ? undefined : cells[column];
    if (cell !== undefined) {
      drawCell(cell, shown, config.labels);
    }
  }
}

function drawCell(cell: HTMLTableCellElement, { change, text }: ShownCell, labels: { readonly before: string; readonly now: string }): void {
  // A formula shows its value, which no word of the source is.
  const own = change.now === text && !isFormula(change.now);
  if (change.before === '') {
    cell.append(newWords(cell));
  } else if (own && change.now === '') {
    cell.replaceChildren(goneWords(change.before, false));
  } else if (own && change.pieces !== null) {
    cell.replaceChildren();
    piecesInto(cell, change.pieces);
  } else {
    const old = box('old', labels.before);
    inlineInto(old.body, change.before);
    const now = box('new', labels.now);
    now.body.append(...cell.childNodes);
    cell.append(old.root, now.root);
    cell.classList.add('cm-change-cell');
  }
}

/** All that stands in a cell, as new. */
function newWords(cell: HTMLTableCellElement): HTMLElement {
  const ins = document.createElement('ins');
  ins.className = 'cm-change-ins';
  ins.append(...cell.childNodes);
  return ins;
}

interface GoneRow {
  readonly element: HTMLTableRowElement;
  readonly row: ShownRow;
}

function removedRows(rows: readonly HTMLTableRowElement[], shown: readonly ShownRow[], columns: number): GoneRow[] {
  const last = new Map<number, HTMLTableRowElement>();
  const gone: GoneRow[] = [];
  for (const row of shown) {
    if (row.change !== 'removed') {
      continue;
    }
    const element = document.createElement('tr');
    element.className = 'cm-change-row-gone';
    element.setAttribute(OLD, '');
    element.dataset['change'] = row.id;
    for (let column = 0; column < columns; column++) {
      const cell = document.createElement('td');
      inlineInto(cell, row.cells.find(({ change }) => change.column === column)?.change.before ?? '');
      element.append(cell);
    }
    putRow(rows, last.get(row.after), row.after, element);
    last.set(row.after, element);
    gone.push({ element, row });
  }
  return gone;
}

function putRow(rows: readonly HTMLTableRowElement[], previous: HTMLTableRowElement | undefined, after: number, element: HTMLTableRowElement): void {
  const at = previous ?? rows[Math.min(after, rows.length - 1)];
  const head = at?.closest('thead') ?? null;
  if (head === null) {
    at?.after(element);
    return;
  }
  // Under the header: the first row of the body, which a table of one row does not have.
  const table = head.parentElement as HTMLTableElement;
  (table.tBodies[0] ?? table.createTBody()).prepend(element);
}

function drawColumn(column: ShownColumn, cells: readonly (readonly HTMLTableCellElement[])[], gone: readonly GoneRow[], { config }: TableChanges): void {
  const { part } = column;
  if (column.change === 'removed') {
    cells.forEach((row, index) => {
      putCell(row, part.after, goneCell(index === 0 ? 'th' : 'td', part.cells[index] ?? '', index === 0 ? config.labels.removed : null));
    });
    for (const { element, row } of gone) {
      const text = row.cells.find(({ change }) => change.beforeColumn === part.beforeColumn)?.change.before ?? '';
      putCell([...element.cells].slice(0, cells[0]?.length ?? 0), part.after, goneCell('td', text, null));
    }
    return;
  }
  const at = part.column ?? -1;
  if (column.change === 'inserted') {
    cells.forEach((row) => row[at]?.classList.add('cm-change-col-added'));
    cells[0]?.[at]?.prepend(sign('plus', config.labels.added));
    return;
  }
  const header = cells[0]?.[at];
  const before = part.cells[0] ?? '';
  const old = goneWords(before, false, header?.textContent ?? '');
  // A column that is only aligned another way has the same words: the bar says it.
  if (header !== undefined && old.textContent !== header.textContent) {
    const ins = newWords(header);
    header.append(...(before === '' ? [ins] : [old, ins]));
  }
}

function goneCell(tag: 'td' | 'th', text: string, label: string | null): HTMLTableCellElement {
  const cell = document.createElement(tag);
  cell.className = 'cm-change-col-gone';
  cell.setAttribute(OLD, '');
  inlineInto(cell, text);
  if (label !== null) {
    cell.prepend(sign('minus', label));
  }
  return cell;
}

/** After the cell of column `after`, behind what was put there before it. */
function putCell(row: readonly HTMLTableCellElement[], after: number, cell: HTMLTableCellElement): void {
  const own = row[after];
  if (own === undefined) {
    row[0]?.before(cell);
    return;
  }
  let at: Element = own;
  while (at.nextElementSibling?.classList.contains('cm-change-col-gone')) {
    at = at.nextElementSibling;
  }
  at.after(cell);
}

function sign(icon: 'plus' | 'minus', label: string): HTMLElement {
  const span = document.createElement('span');
  span.className = `cm-change-sign cm-change-sign-${icon}`;
  span.setAttribute('role', 'img');
  span.setAttribute('aria-label', label);
  span.setAttribute(OLD, '');
  span.innerHTML = changeIcon(icon);
  return span;
}
