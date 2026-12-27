/**
 * Where the caret goes in a note that starts with a table (D-331): Live Preview shows the block holding the
 * caret as source, so an open at offset 0 showed such a table raw. Behind the table it stays rendered.
 */
import { markdownLanguage } from '@codemirror/lang-markdown';

import { frontmatterEnd } from '../markdown-frontmatter';
import { realTableExtent } from '../../../../shared/markdown/drawn-blocks';

const BLANK_LINE = /\n[ \t]*(?=\n|$)/g;

/**
 * The start of the line behind a table that is the first block after the frontmatter and blank lines, or `null`:
 * no such table, or nothing behind it (a last line without a newline -- no position is outside the table, and
 * opening never adds text). `text` in the editor's `\n` form. Parses the leading block only, with its own
 * parser: the view's language may still be the previous tab's when a document loads.
 */
export function caretBehindLeadingTable(text: string): number | null {
  const body = frontmatterEnd(text);
  const start = body + /^(?:[ \t]*\n)*/.exec(text.slice(body))![0].length;
  BLANK_LINE.lastIndex = start;
  const blank = BLANK_LINE.exec(text);
  const block = text.slice(start, blank === null ? text.length : blank.index);
  const first = markdownLanguage.parser.parse(block).topNode.firstChild;
  if (first === null || first.name !== 'Table') {
    return null;
  }
  const extent = realTableExtent(first);
  if (extent === null) {
    return null;
  }
  const newline = text.indexOf('\n', start + extent.to);
  return newline === -1 ? null : newline + 1;
}
