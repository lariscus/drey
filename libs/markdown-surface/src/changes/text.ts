import { CHEVRON_SIZE, ICON_SIZE, iconMarkup } from '../../../../shared/icon-make';
import type { BlockKind, WordPiece } from '../../../../shared/change-blocks';
import { blockMarkdown } from '../live-preview/block-markdown';
import { applyTableFormulas, type TableFormulaMessages } from '../live-preview/table-formula-dom';

/** The DOM of the old text: words struck out, and whole blocks in a box or a tint of their own. */

/** On everything drawn for the text before: it is in no source, so the table's lookups and a copy pass over it. */
export const OLD = 'data-change-old';

const PATHS = {
  plus: '<path d="M5 12h14M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  cross: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  question: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
} as const;

export function changeIcon(name: keyof typeof PATHS): string {
  return `${iconMarkup(name === 'undo' ? ICON_SIZE : CHEVRON_SIZE)}${PATHS[name]}</svg>`;
}

/** The text before is to be read, not used: no link to follow, no picture to load, no box to tick. */
function inert(root: HTMLElement): void {
  for (const link of root.querySelectorAll('a')) {
    link.removeAttribute('href');
  }
  for (const box of root.querySelectorAll('input')) {
    box.disabled = true;
  }
}

function parsed(html: string): HTMLElement {
  // A document of its own: a picture in it is never asked for.
  const root = document.implementation.createHTMLDocument('').createElement('div');
  root.innerHTML = html;
  for (const picture of root.querySelectorAll('img')) {
    picture.replaceWith(picture.alt === '' ? (picture.getAttribute('src') ?? '') : picture.alt);
  }
  return root;
}

function fill(target: HTMLElement, html: string): void {
  target.append(...parsed(html).childNodes);
  inert(target);
}

/** A run of words, formatted as in a line. */
export function inlineInto(target: HTMLElement, markdown: string): void {
  // Not `trim`med: the space beside a word is part of the run. The escape of a pipe is a table's own.
  fill(target, blockMarkdown.renderInline(markdown.replace(/\\\|/g, '|').replace(/\n/g, ' ')));
}

/** Words that are gone, struck out; `next`: the new ones right after them. */
export function goneWords(text: string, plain: boolean, next = ''): HTMLElement {
  const del = document.createElement('del');
  // The new words follow at once: the room between them is drawn, for the note has none there.
  del.className = next === '' || /\s$/.test(text) || /^\s/.test(next) ? 'cm-change-del' : 'cm-change-del cm-change-del-apart';
  del.setAttribute(OLD, '');
  if (plain) {
    del.textContent = text;
  } else {
    inlineInto(del, text);
  }
  return del;
}

/** The new words that stand right after the removed ones at `index`. */
export function cameAfter(pieces: readonly WordPiece[], index: number): string {
  const next = pieces[index + 1];
  return next?.kind === 'inserted' ? next.text : '';
}

/** A cell's text word by word: what stayed, what went, what came. */
export function piecesInto(target: HTMLElement, pieces: readonly WordPiece[]): void {
  for (const [index, piece] of pieces.entries()) {
    if (piece.kind === 'removed') {
      target.append(goneWords(piece.text, false, cameAfter(pieces, index)));
    } else if (piece.kind === 'inserted') {
      const ins = document.createElement('ins');
      ins.className = 'cm-change-ins';
      inlineInto(ins, piece.text);
      target.append(ins);
    } else {
      inlineInto(target, piece.text);
    }
  }
}

/** Words that would come, after those that would go. */
export function comingWords(text: string, plain: boolean, apart: boolean): HTMLElement {
  const ins = document.createElement('ins');
  ins.className = apart ? 'cm-change-ins cm-proposal-apart' : 'cm-change-ins';
  ins.setAttribute(OLD, '');
  if (plain) {
    ins.textContent = text;
  } else {
    inlineInto(ins, text);
  }
  return ins;
}

/** Whether the coming words at `index` need room before them: the note's own space stands behind what goes. */
export function standsApart(pieces: readonly WordPiece[], index: number): boolean {
  const before = pieces[index - 1];
  return before?.kind === 'inserted' && !/\s$/.test(before.text) && !/^\s/.test(pieces[index]!.text);
}

/** A box with its sign and its label; the caller puts the text into `body`. `stands`: that text is the note's own. */
export function box(kind: 'old' | 'new', label: string, stands = kind === 'new'): { readonly root: HTMLElement; readonly body: HTMLElement } {
  const root = document.createElement('div');
  root.className = `cm-change-box cm-change-box-${kind}`;
  root.innerHTML = changeIcon(kind === 'old' ? 'minus' : 'plus');
  const text = document.createElement('div');
  text.className = 'cm-change-text';
  const small = document.createElement('small');
  small.textContent = label;
  small.setAttribute(OLD, '');
  const body = document.createElement('div');
  body.className = 'cm-change-body';
  text.append(small, body);
  root.append(text);
  if (!stands) {
    root.setAttribute(OLD, '');
  }
  return { root, body };
}

const VERBATIM: ReadonlySet<BlockKind> = new Set(['frontmatter', 'html', 'other']);

/** A whole block as it was: formatted, or as plain text where the surface shows plain text. */
export function blockInto(target: HTMLElement, markdown: string, kind: BlockKind, source: boolean, messages: TableFormulaMessages): void {
  if (source || VERBATIM.has(kind)) {
    target.classList.add('cm-change-plain');
    target.textContent = markdown;
    return;
  }
  // `lp-html` is the look of rendered Markdown in the text: its tables, its links.
  target.classList.add('lp-html');
  const indent = /^[ \t]*/.exec(markdown)![0];
  const text = indent === '' ? markdown : markdown.split('\n').map((line) => (line.startsWith(indent) ? line.slice(indent.length) : line)).join('\n');
  fill(target, blockMarkdown.render(text).trim());
  if (target.querySelector('table') !== null) {
    applyTableFormulas(target, text, messages);
  }
}
