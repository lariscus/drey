/** What a model reads of a page: its boxes and arrows with ids, names and ends, and no colours, shapes or places. Prompt text. */
import { arrowName, parentsOf, type Cell, type Page } from './drawing-cells';

const MOST = 400;
const MOST_TEXTS = 5;

/** Signs nobody sees, or that turn the text around them. */
const UNSEEN = /[\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;
const PLAIN_ID = /^[\p{L}\p{N}_.:-]{1,100}$/u;

/** Text from the file, in quotes and in one line. */
export const quotedText = (text: string): string => JSON.stringify(text).replace(UNSEEN, (sign) => `\\u${sign.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** An id is text from the file too: as it is only where it is one plain word. */
export const idText = (id: string): string => (PLAIN_ID.test(id) ? id : quotedText(id));

const quoted = (name: string): string => (name === '' ? '(no name)' : quotedText(name.length > 300 ? `${name.slice(0, 300)}…` : name));

function boxLine(page: Page, cell: Cell): string {
  const around = parentsOf(page, cell).find(({ kind }) => kind === 'box');
  return `- ${idText(cell.id)}: ${quoted(cell.name)}${around === undefined ? '' : ` (inside ${idText(around.id)})`}`;
}

function arrowLine(page: Page, cell: Cell): string {
  const end = (id: string): string => (page.cells.has(id) ? idText(id) : 'nothing');
  const name = arrowName(page, cell);
  const more = (page.labels.get(cell.id) ?? []).slice(cell.name === '' ? 1 : 0, MOST_TEXTS).map((text) => `${idText(text.id)}: ${quoted(text.name)}`);
  return `- ${idText(cell.id)}: ${end(cell.source)} -> ${end(cell.target)}${name === '' ? '' : ` ${quoted(name)}`}${more.length === 0 ? '' : ` (also on it: ${more.join(', ')})`}`;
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
