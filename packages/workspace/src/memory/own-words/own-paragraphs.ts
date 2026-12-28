/**
 * What the owner typed, cut into paragraphs, each with whether it is a whole statement of his. What he quotes or sets
 * as code is somebody else's, and a list right under a lead-in ("Things I never want:") says nothing without it. Pure.
 */

/** Stands in his text for a passage he pasted or dropped in: the program saw that, so nobody guesses from the layout. */
export const PASTED = '\uFFFC';

export interface OwnParagraph {
  readonly text: string;
  readonly his: boolean;
}

interface Block {
  text: string;
  /** Quoted, or code. */
  readonly foreign: boolean;
  readonly point: boolean;
}

const FENCE = /^\s*(`{3,}|~{3,})(.*)$/;
const QUOTE = /^\s*>/;
const POINT = /^\s*(?:[-*+\u2022\u2013\u2014]|\(?\d+[.)]|\(?[a-z]\))\s+/i;
const HEADING = /^\s*#{1,6}\s/;

/** Quotation marks of any kind, code marks, struck-out text; an apostrophe inside a word is none. */
const MARKS = /["\u201c-\u201f\u00ab\u00bb\u2039\u203a\u300c-\u300f`]|~~|(?<![\p{L}\p{N}])['\u2018\u201a\u201b]/u;
/** A name he puts in marks, up to three words, is still his sentence: call it "Till". */
const NAMED = /(["\u201c-\u201f\u00ab\u00bb`])(?:[^\s"\u201c-\u201f\u00ab\u00bb`]+ ?){1,3}["\u201c-\u201f\u00ab\u00bb`]/gu;

export const flat = (text: string): string => text.replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();

/** Closed by the same mark, at least as long, with nothing after it. */
const closesFence = (mark: RegExpExecArray | null, fence: string): boolean => mark !== null && mark[1]!.startsWith(fence) && mark[2]!.trim() === '';

/** The blocks of a message; a blank line, a list point, and every change between his text and a quote starts one. */
function blocksOf(message: string): readonly Block[] {
  const blocks: Block[] = [];
  let open: Block | null = null;
  let fence: string | null = null;
  const put = (line: string, foreign: boolean, point = false): void => {
    if (open === null || point || open.foreign !== foreign) {
      open = { text: line, foreign, point };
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
    } else if (QUOTE.test(line)) {
      put(line, true);
    } else {
      put(line.replace(POINT, ''), false, POINT.test(line));
    }
  }
  return blocks;
}

export function paragraphsOf(message: string): readonly OwnParagraph[] {
  /** The line before leads into what follows; it holds for every point of a list. */
  let led = false;
  return blocksOf(message).map(({ text: raw, foreign, point }) => {
    const text = flat(raw);
    const leads = !foreign && (HEADING.test(raw) || text.endsWith(':'));
    const his = !foreign && !leads && !led && !MARKS.test(raw.replace(NAMED, ''));
    led = leads || (led && point);
    return { text, his };
  });
}
