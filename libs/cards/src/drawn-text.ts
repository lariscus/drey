/**
 * The words of what a card has drawn, and where each stands: a comment quotes them, and its mark is put back at them.
 * Buttons that only fold, drawings and what is put in for comments are no words of the text.
 */

const APART = '[data-control], [data-comment-slot], .cr-comment, .cr-by, .cr-sign, svg, figure:not(.cr-written)';
const BLOCK = '.cr-entry > div, li, p, tr, pre, blockquote, figcaption, .cr-item, .cr-heading, .cr-line';

export interface DrawnText {
  readonly text: string;
  readonly pieces: readonly { readonly node: Text; readonly from: number }[];
}

export function drawnText(root: HTMLElement): DrawnText {
  const pieces: { node: Text; from: number }[] = [];
  let text = '';
  let block: Element | null = null;
  let cell: Element | null = null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node !== null; node = walker.nextNode() as Text | null) {
    const parent = node.parentElement;
    if (parent === null || node.data === '' || parent.closest(APART) !== null) {
      continue;
    }
    const ownBlock = parent.closest(BLOCK);
    const ownCell = parent.closest('td') ?? parent.closest('th');
    if (text !== '' && ownBlock !== block) {
      text += '\n';
    } else if (text !== '' && ownCell !== cell) {
      text += ' ';
    }
    block = ownBlock;
    cell = ownCell;
    pieces.push({ node, from: text.length });
    text += node.data;
  }
  return { text, pieces };
}

/** The words of `range` that lie in the drawn text, and where they begin in it; `quote` '' for none. */
export function wordsIn({ text, pieces }: DrawnText, range: Range): { readonly quote: string; readonly from: number } {
  let from = -1;
  let to = -1;
  for (const { node, from: at } of pieces) {
    if (!range.intersectsNode(node)) {
      continue;
    }
    const start = range.startContainer === node ? range.startOffset : 0;
    const end = range.endContainer === node ? range.endOffset : node.data.length;
    if (end > start) {
      from = from < 0 ? at + start : from;
      to = at + end;
    }
  }
  const words = from < 0 ? '' : text.slice(from, to);
  return { quote: words.trim(), from: from + words.length - words.trimStart().length };
}

/** Puts `<mark>`s around the words between two places of the text; the pieces are read anew before the next call. */
export function markWords({ pieces }: DrawnText, from: number, to: number, id: string, className: string): readonly HTMLElement[] {
  const marks: HTMLElement[] = [];
  for (const { node, from: at } of pieces) {
    const start = Math.max(0, from - at);
    const end = Math.min(node.data.length, to - at);
    if (end <= start) {
      continue;
    }
    const words = start === 0 ? node : node.splitText(start);
    if (end - start < words.data.length) {
      words.splitText(end - start);
    }
    const mark = document.createElement('mark');
    mark.className = className;
    mark.dataset['reviewId'] = id;
    words.replaceWith(mark);
    mark.append(words);
    marks.push(mark);
  }
  return marks;
}

/** Takes the marks out again and leaves the text as it was drawn. */
export function unmark(marks: readonly HTMLElement[]): void {
  for (const mark of [...marks].reverse()) {
    const parent = mark.parentNode;
    mark.replaceWith(...mark.childNodes);
    parent?.normalize();
  }
}
