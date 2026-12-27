/** What a model reads of a page: its boxes and arrows with ids, names and ends, and no colours, shapes or places. Prompt text. */
import { arrowName, parentsOf, type Cell, type Page } from './drawing-cells';

const MOST = 400;

const quoted = (name: string): string => (name === '' ? '(no name)' : JSON.stringify(name.length > 300 ? `${name.slice(0, 300)}…` : name));

function boxLine(page: Page, cell: Cell): string {
  const around = parentsOf(page, cell).find(({ kind }) => kind === 'box');
  return `- ${cell.id}: ${quoted(cell.name)}${around === undefined ? '' : ` (inside ${around.id})`}`;
}

function arrowLine(page: Page, cell: Cell): string {
  const end = (id: string): string => (page.cells.has(id) ? id : 'nothing');
  const name = arrowName(page, cell);
  return `- ${cell.id}: ${end(cell.source)} -> ${end(cell.target)}${name === '' ? '' : ` ${quoted(name)}`}`;
}

function section(title: string, lines: readonly string[]): string[] {
  const more = lines.length > MOST ? [`(${lines.length - MOST} more are not shown; ask for them with \`find\`)`] : [];
  return [`${title} (${lines.length}):`, ...lines.slice(0, MOST), ...more];
}

/** `find`: only what has these words in its name, and the arrows at it. */
export function listPage(page: Page, find = ''): string {
  const words = find.trim().toLowerCase();
  const cells = [...page.cells.values()];
  const hit = new Set(cells.filter((cell) => (cell.kind === 'arrow' ? arrowName(page, cell) : cell.name).toLowerCase().includes(words)).map(({ id }) => id));
  const boxes = cells.filter(({ kind, id }) => kind === 'box' && hit.has(id)).map((cell) => boxLine(page, cell));
  const arrows = cells.filter(({ kind, id, source, target }) => kind === 'arrow' && (hit.has(id) || hit.has(source) || hit.has(target))).map((cell) => arrowLine(page, cell));
  return [...section('Boxes', boxes), ...section('Arrows', arrows)].join('\n');
}
