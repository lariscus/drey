/**
 * Which of the suite's owner languages a text is in (req-587): English or
 * German, told apart by their common function words, with an umlaut or ß
 * counting for German. Deterministic and small on purpose: the suite's says
 * are a sentence or three, and only "the reply is in another language than
 * the owner's turn" has to be caught. Ticket ids, names and code count for
 * neither side; a text with no lead (too short, or a tie) is `null`.
 */
import type { EvalLanguage } from './eval-case';

const ENGLISH = new Set([
  'the', 'a', 'and', 'or', 'is', 'are', 'were', 'be', 'i', 'you', 'it', 'to', 'of', 'on', 'for', 'with', 'what', 'which', 'who',
  'do', 'does', 'did', "don't", "can't", 'not', 'no', 'have', 'has', 'should', 'would', 'this', 'that', 'there', 'know', 'last', 'time', 'give',
  'me', 'my', 'your', 'he', 'she', 'we', 'they', 'if', 'but', 'from', 'at', 'by', 'about', "i'll", "i'm", "it's", "there's",
]);
const GERMAN = new Set([
  'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'und', 'oder', 'ist', 'sind', 'ich', 'du', 'dir', 'dich', 'mir',
  'mich', 'es', 'er', 'wir', 'ihr', 'nicht', 'kein', 'keine', 'keinen', 'welche', 'welchen', 'welches', 'welcher', 'wer', 'wie', 'mit', 'zu',
  'von', 'auf', 'für', 'bei', 'soll', 'sollte', 'weiß', 'letzte', 'letztes', 'letzten', 'mal', 'gib', 'gibt', 'auch', 'aber', 'noch', 'schon', 'dein',
  'deine', 'meine', 'mein', 'wenn', 'dann', 'hier', 'genau', 'bitte', 'kann', 'kannst', 'gerade', 'warte', 'wartet', 'sag', 'sagen', 'klar', 'jetzt', 'liegt', 'nach', 'nur', 'sich', 'im', 'am', 'zum', 'zur', 'hat', 'habe', 'hast', 'bin', 'bist', 'dass',
]);
const UMLAUT = /[äöüß]/;

export function languageOf(text: string): EvalLanguage | null {
  const words = text.toLowerCase().replace(/[‘’]/g, "'").match(/[\p{L}']+/gu) ?? [];
  let english = 0;
  let german = 0;
  for (const word of words) {
    if (GERMAN.has(word) || UMLAUT.test(word)) {
      german += 1;
    } else if (ENGLISH.has(word)) {
      english += 1;
    }
  }
  if (english === german) {
    return null;
  }
  return english > german ? 'en' : 'de';
}
