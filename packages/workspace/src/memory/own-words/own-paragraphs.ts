/**
 * A message of the owner cut into paragraphs, each with whether it can be his own statement at all. What he quotes or
 * pastes as code, a list point, and what stands right under a lead-in ("Things I never want:") cannot: the words are
 * somebody else's, or their meaning lies in the text around them. Pure.
 */

export interface OwnParagraph {
  readonly text: string;
  readonly his: boolean;
}

interface Block {
  text: string;
  /** Quoted, code, a list point, a table, a heading, or a line set in like code. */
  readonly foreign: boolean;
}

const FENCE = /^\s*(`{3,}|~{3,})(.*)$/;
const QUOTE = /^\s*>/;
const POINT = /^\s*(?:[-*+\u2022\u2013\u2014]|\(?\d+[.)]|\(?[a-z]\))\s+/i;
const SET_APART = /^(?:\s*(?:#{1,6}\s|\|)| {4}|\t)/;
const HEADING = /^\s*#{1,6}\s/;

/** Quotation marks of any kind, code marks, struck-out text; an apostrophe inside a word is none. */
const MARKS = /["\u201c-\u201f\u00ab\u00bb\u2039\u203a\u300c-\u300f`]|~~|(?<![\p{L}\p{N}])['\u2018\u201a\u201b]/u;
/** A name he puts in marks, up to three words, is still his sentence: call it "Till". */
const NAMED = /(["\u201c-\u201f\u00ab\u00bb`])(?:[^\s"\u201c-\u201f\u00ab\u00bb`]+ ?){1,3}["\u201c-\u201f\u00ab\u00bb`]/gu;

export const flat = (text: string): string => text.replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();

/** Closed by the same mark, at least as long, with nothing after it. */
const closesFence = (mark: RegExpExecArray | null, fence: string): boolean => mark !== null && mark[1]!.startsWith(fence) && mark[2]!.trim() === '';

/** The blocks of a message; a blank line, and every change between his text and something set apart, starts one. */
function blocksOf(message: string): readonly Block[] {
  const blocks: Block[] = [];
  let open: Block | null = null;
  let fence: string | null = null;
  let quoted = false;
  const put = (line: string, foreign: boolean, starts = false): void => {
    if (open === null || starts || open.foreign !== foreign) {
      open = { text: line, foreign };
      blocks.push(open);
    } else {
      open.text += `\n${line}`;
    }
  };
  for (const line of message.split(/\r?\n/)) {
    const mark = FENCE.exec(line);
    if (fence !== null || mark !== null) {
      fence = fence === null ? mark![1]! : closesFence(mark, fence) ? null : fence;
      put(line, true);
    } else if (line.trim() === '') {
      open = null;
      quoted = false;
    } else {
      quoted ||= QUOTE.test(line);
      const point = POINT.test(line);
      // A line after a list point belongs to the point, one after a quoted line to the quote.
      put(line, quoted || point || SET_APART.test(line) || (open as Block | null)?.foreign === true, point);
    }
  }
  return blocks;
}

const leadsIn = (block: Block | undefined): boolean => block !== undefined && (HEADING.test(block.text) || (!block.foreign && flat(block.text).endsWith(':')));

export function paragraphsOf(message: string): readonly OwnParagraph[] {
  const blocks = blocksOf(message);
  let marked = false;
  return blocks.map((block, i) => {
    // A quotation may open in one paragraph and close in a later one: from the first mark on nothing is surely his.
    marked ||= !block.foreign && MARKS.test(block.text.replace(NAMED, ''));
    const text = flat(block.text);
    return { text, his: !block.foreign && !marked && !leadsIn(blocks[i - 1]) && !text.endsWith(':') };
  });
}
