/**
 * How the voice for both languages reads a sentence: as German, as English, or finding out by itself (`auto`). It says a
 * sentence better when it is told the language, and one with words of both better when it is not.
 */
import { AT_HOME, ENGLISH_IN_GERMAN, ENGLISH_ONLY, GERMAN_ONLY } from './reading-words';
import type { SpokenLanguage } from './spoken-words';

export type Reading = 'german' | 'english' | 'auto';

/** *mergen*, *gemergt*, *deployte*: an English verb with a German ending. */
const VERB = /^(?:ge)?(?:merg|deploy|commit|push|pull|releas|updat|debugg|refactor|rebas|review)(?:en|e|t|te|ten|st|ed|t?es?)$/;
/** *Listening*, *Pricing*; not *Lehrling*, *anfing*, *gering*, *Ding*. */
const ING = /(?<![fghlw]|^d|^[bz]?w|\bsp|^b|^st|^(?:ge|he)?r|^gemess|^mess)ing$/;
const CODE = /\p{Ll}\p{Lu}|^(?:npm|npx|json|yaml|html|css|true|false)$/u;
/** A German noun: no English word ends like this. */
const GERMAN_NOUN = /^\p{Lu}\p{Ll}{2,}(?:ung|ungen|heit|heiten|keit|keiten|schaft|schaften)$/u;

const isEnglishInGerman = (word: string, small: string): boolean =>
  !AT_HOME.has(small) && !AT_HOME.has(small.replace(/s$/, '')) && (ENGLISH_IN_GERMAN.has(small) || ENGLISH_IN_GERMAN.has(small.replace(/s$/, '')) || VERB.test(small) || ING.test(small) || CODE.test(word));

/** `answer`: the language of the whole answer, for what is of both languages: *die*, *hat*, a sentence such as *Moment.* */
export function readingOf(text: string, answer: SpokenLanguage): Reading {
  let [german, english, mixed, nouns] = [0, 0, 0, 0];
  for (const [word] of text.replace(/['’](?=\p{L})/gu, '').matchAll(/\p{L}+/gu)) {
    const small = word.toLowerCase();
    if (/^\p{Lu}{2,}$/u.test(word)) {
      continue; // IT, ES, API: letters, no words
    }
    if (GERMAN_ONLY.has(small) || (answer === 'de' && (small === 'die' || small === 'hat'))) {
      german += 1;
    } else if (ENGLISH_ONLY.has(small)) {
      english += 1;
    } else if (/[äöüß]/.test(small)) {
      german += /^\p{Lu}/u.test(word) ? 0 : 1; // Müller and Köln stand in English sentences too
    } else if (isEnglishInGerman(word, small)) {
      mixed += 1;
    } else if (GERMAN_NOUN.test(word)) {
      nouns += 1;
    }
  }
  if (german === 0 && english === 0) {
    return answer === 'en' ? 'english' : mixed > 0 ? 'auto' : 'german';
  }
  if (german === 0) {
    return nouns > 0 ? 'auto' : 'english';
  }
  return english > 0 || mixed > 0 ? 'auto' : 'german';
}
