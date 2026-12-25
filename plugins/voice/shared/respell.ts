/** Puts the English words of a German sentence the way a German voice says them right; whole words only. */
import { ENGLISH_VERBS, ENGLISH_WORDS } from './english-words';

const own = (list: Readonly<Record<string, string>>, word: string): string | undefined => (Object.hasOwn(list, word) ? list[word] : undefined);
const VERB = new RegExp(`^(ge)?(${Object.keys(ENGLISH_VERBS).join('|')})(e|en|est|e?t|e?te[nmrs]?)$`);

function respelled(word: string): string | undefined {
  const noun = own(ENGLISH_WORDS, word);
  if (noun !== undefined) {
    return noun;
  }
  const single = word.endsWith('s') ? own(ENGLISH_WORDS, word.slice(0, -1)) : undefined;
  if (single !== undefined) {
    return `${single}s`;
  }
  const verb = VERB.exec(word);
  return verb === null ? undefined : `${verb[1] ?? ''}${ENGLISH_VERBS[verb[2]!]}${verb[3]}`;
}

export function forGermanVoice(text: string): string {
  return text.replace(/(?<![\p{L}\d])\p{L}+(?![\p{L}\d])/gu, (word) => {
    const said = respelled(word.toLowerCase());
    if (said === undefined) {
      return word;
    }
    return /^\p{Lu}/u.test(word) ? said[0]!.toUpperCase() + said.slice(1) : said;
  });
}
