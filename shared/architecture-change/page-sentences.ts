/** Whether a page says a sentence, whatever signs, spaces and line breaks it is written with. */
import MarkdownIt from 'markdown-it';
import { readMarkdownPage, type MarkdownToken } from './markdown-page';

const markdown = new MarkdownIt({ html: true });
/** A missing sentence has at least so many words: fewer say too little to be looked for or to be judged. */
const FEWEST_WORDS = 5;
/** A page may be shorter in what it says, but one or two words are no sentence somebody can judge. */
const FEWEST_QUOTED = 3;
const WORDS = /[\p{L}\p{N}][^\s]*/gu;
/** A sentence ends and another begins; `e.g. Drey` ends none. */
const NEXT_SENTENCE = /[\p{L}\p{N}`)]{3}[.!?]["')]?\s+["'(`]?\p{Lu}/u;
const END = /[.!?]["')\]]*$/;
/** `e.g.`, `z.B.`: a point, one letter and a point. */
const SHORTENED = /\.\p{L}\.$/u;
const UNSEEN = /[\u00ad\u200b-\u200d\u2060\ufeff]/g;

/** The words somebody reads: names without backticks, links without their address. */
function wordsOf(tokens: readonly MarkdownToken[]): string {
  return tokens
    .map(({ type, content, children }) => {
      if (type === 'image') {
        return wordsOf(children ?? []);
      }
      return type === 'softbreak' || type === 'hardbreak' || (type === 'html_inline' && /^<br\b/i.test(content)) ? ' ' : type === 'html_inline' ? '' : content;
    })
    .join('');
}

const evened = (text: string): string => text.normalize('NFC').replace(UNSEEN, '').replace(/[“”„]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
const readable = (text: string): string => evened(wordsOf(markdown.parseInline(text, {})[0]?.children ?? []));
/** As it is written: a name such as `<name>` or `__init__` is quoted without its backticks and is no sign of Markdown then. */
const written = (text: string): string => evened(text.replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1').replace(/`/g, '').replace(/\\\|/g, '|'));

/** Whether it is one whole sentence that says something: it has five words, an end, and no second one behind it. */
export function isWholeSentence(text: string): boolean {
  const words = readable(text);
  return (words.match(WORDS) ?? []).length >= FEWEST_WORDS && END.test(words) && !NEXT_SENTENCE.test(words);
}

/** Whether a quotation is long enough to be a sentence. */
export const isQuotable = (text: string): boolean => (written(text).match(WORDS) ?? []).length >= FEWEST_QUOTED;

/** One text for each paragraph, heading, item or cell. What stands in a comment or a code block nobody reads as a sentence. */
export const textsOnPage = (page: string): readonly string[] =>
  readMarkdownPage(page.replace(/^\uFEFF/, '')).tokens.flatMap(({ type, children }) => (type === 'inline' ? [evened(wordsOf(children ?? []))] : []));

/** Whether the sentence stands there word for word as a whole: a piece of one may mean the opposite. */
export function saysSentence(texts: readonly string[], sentence: string): boolean {
  // An item or a cell of a table often ends without a point.
  const wanted = [...new Set([readable(sentence), written(sentence)])].map((one) => one.replace(/[.!?]$/, '')).filter((one) => one !== '');
  return texts.some((text) => wanted.some((one) => standsIn(text, one)));
}

function standsIn(text: string, wanted: string): boolean {
  for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + 1)) {
    const [before, after] = [text.slice(0, at).trimEnd(), text.slice(at + wanted.length)];
    if ((before === '' || (END.test(before) && !SHORTENED.test(before))) && /^(?:$|[.!?](?:["')\]]*(?:\s|$)))/.test(after) && (before === '' || /\s/.test(text[at - 1]!))) {
      return true;
    }
  }
  return false;
}
