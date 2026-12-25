/** Whether a page says a sentence, whatever signs, spaces and line breaks it is written with. */
import MarkdownIt from 'markdown-it';
import { readMarkdownPage, type MarkdownToken } from './markdown-page';

const markdown = new MarkdownIt({ html: true });
/** A missing sentence has at least so many words: fewer say too little to be looked for or to be judged. */
const FEWEST_WORDS = 5;
const WORDS = /[\p{L}\p{N}][^\s]*/gu;
/** A sentence ends and another begins; `e.g. Drey` ends none. */
const NEXT_SENTENCE = /[\p{L}\p{N}`)]{3}[.!?]["')]?\s+["'(`]?\p{Lu}/u;

/** The words somebody reads: names without backticks, links without their address. */
function wordsOf(tokens: readonly MarkdownToken[]): string {
  return tokens
    .map(({ type, content, children }) => {
      if (type === 'image') {
        return wordsOf(children ?? []);
      }
      return type === 'softbreak' || type === 'hardbreak' || type === 'html_inline' ? ' ' : content;
    })
    .join('');
}

const evened = (text: string): string => text.normalize('NFC').replace(/\s+/g, ' ').trim();
const readable = (text: string): string => evened(wordsOf(markdown.parseInline(text, {})[0]?.children ?? []));

/** Whether it is one whole sentence that says something: it has five words, an end, and no second one behind it. */
export function isWholeSentence(text: string): boolean {
  const words = readable(text);
  return (words.match(WORDS) ?? []).length >= FEWEST_WORDS && /[.!?]["')]?$/.test(words) && !NEXT_SENTENCE.test(words);
}

/** One text for each paragraph, heading, item or cell. What stands in a comment or a code block nobody reads as a sentence. */
export const textsOnPage = (page: string): readonly string[] =>
  readMarkdownPage(page.replace(/^\uFEFF/, '')).tokens.flatMap(({ type, children }) => (type === 'inline' ? [evened(wordsOf(children ?? []))] : []));

/** Whether the sentence stands there word for word, and not as a piece of other words. */
export function saysSentence(texts: readonly string[], sentence: string): boolean {
  const wanted = readable(sentence);
  const isPart = (sign: string | undefined): boolean => sign !== undefined && /[\p{L}\p{N}]/u.test(sign);
  return wanted !== '' && texts.some((text) => {
    for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + 1)) {
      const end = at + wanted.length;
      if (!(isPart(text[at - 1]) && isPart(wanted[0])) && !(isPart(text[end]) && isPart(wanted.at(-1)))) {
        return true;
      }
    }
    return false;
  });
}
