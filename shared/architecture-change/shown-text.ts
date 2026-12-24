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
  const hasTitle = tokens.some(({ children }) => (children ?? []).some((child) => child.attrGet('title') !== null));
  return !hasTitle && wordsOfRuns(cells.flat()) === wordsIn(lines.replace(MARKS, ''));
}
