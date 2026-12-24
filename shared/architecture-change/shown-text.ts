import type { PageBlock, Run } from './changed-page';
import type { MarkdownToken } from './markdown-page';

/** What is left of a text without spaces and without the signs Markdown is written with. */
const wordsIn = (text: string): string => text.replace(/[\s!-/:-@[-`{-~]+/g, '');
/** What stands before the text of an item or a quotation. */
const MARKS = /^(?:[\s>]|[-*+](?=\s)|\d{1,9}[.)](?=\s))+/;

/** The words of the runs, and after each link its address. */
function wordsOfRuns(runs: readonly Run[]): string {
  let [words, linked] = ['', ''];
  runs.forEach(({ text, href }, i) => {
    words += wordsIn(text);
    linked += text;
    if (href !== runs[i + 1]?.href) {
      // An address in angle brackets is its own text.
      words += href === null || href === linked || href === `mailto:${linked}` ? '' : wordsIn(decoded(href));
      linked = '';
    }
  });
  return words;
}

function decoded(href: string): string {
  try {
    return decodeURI(href);
  } catch {
    return href;
  }
}

/** Whether whoever sees the block sees every word of its lines, such as not the title of a link or a cell too many. */
export function isShownInFull({ kind, cells, source, mark }: PageBlock, tokens: readonly MarkdownToken[], lines: string): boolean {
  if (kind === 'code' || kind === 'diagram') {
    const [token] = tokens;
    const isFence = token?.type === 'fence';
    return !isFence || (token.info.trim() === (kind === 'diagram' ? 'mermaid' : mark) && source === token.content);
  }
  const inside = tokens.flatMap(({ children }) => children ?? []);
  const isAligned = tokens.some((token) => token.attrGet('style') !== null);
  // Words that are struck out say the opposite of what the block would show.
  const isPlain = inside.every((child) => child.attrGet('title') === null && child.type !== 's_open');
  return isPlain && !isAligned && wordsOfRuns(cells.flat()) === wordsIn(lines.replace(MARKS, ''));
}

/** Tokens that make something else of the same words with the same look. */
const SIGNS = new Set(['image', 'html_inline', 'hardbreak']);

/** What the block does not say of its lines: live HTML or a code block, a picture or a link, a fixed line break, the written number of an item, how a column is aligned. */
export function signsOf({ mark, kind }: PageBlock, tokens: readonly MarkdownToken[], lines: string): string {
  let [open, words] = [0, 0];
  const inside = tokens.flatMap(({ children }) => children ?? []).flatMap(({ type, nesting, content }) => {
    const isLook = type.startsWith('strong_') || type.startsWith('em_');
    open += isLook ? nesting : 0;
    const said = SIGNS.has(type) ? [`${type} ${words}`] : isLook && open > 1 ? [`${type} ${open}`] : [];
    words += type === 'text' ? wordsIn(content).length : 0;
    return said;
  });
  const number = kind === 'item' && mark !== '•' ? (/\d+[.)]/.exec(lines)?.[0] ?? '') : '';
  const aligned = tokens.map((token) => token.attrGet('style') ?? '').filter((style) => style !== '');
  return [tokens[0]?.type, number, ...aligned, ...inside].join(' ');
}
