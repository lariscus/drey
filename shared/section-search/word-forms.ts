/**
 * Other forms of a German or English word, by its ending alone: `Rechnungen` and `Rechnung`, `Häuser` and `Haus`,
 * `companies` and `company`. No language is asked for and no dictionary read, so an irregular word is missed (`mice`,
 * `gegangen`), and now and then a word is taken for a form that is none (`Reisen`, `Reis`). Words are compared folded.
 */
import { foldText } from './fold.js';

/** What the word in the text has to have to count, for its letters alone could be a word of another kind. */
type Needs = 'nothing' | 'capital' | 'umlaut';

/** Endings that stand for one another after a stem that fits. */
interface Family {
  readonly stem: RegExp;
  readonly endings: readonly string[];
  /** A bare stem counts only as a noun with its capital: always, or up to so many letters. */
  readonly bareIsNoun?: number;
  /** After a, o or u the endings with `er` count only with an umlaut: `Häuser`, but not `Hammer` for `Hamm`. */
  readonly erWithUmlaut?: boolean;
}

const FAMILIES: readonly Family[] = [
  // Tag, Tage, Tagen; Rechnung, Rechnungen; klein, kleine. Short ones as nouns only: `Seiten` is no form of `seit`.
  { stem: /^.{3,}$/, endings: ['', 'e', 'em', 'en', 'es'], bareIsNoun: 4 },
  { stem: /^.{4,}$/, endings: ['', 'e', 'en', 'es', 's'], bareIsNoun: 4 },
  // Karte, Karten; Fenster, Fenstern, Fensters.
  { stem: /^.{3,}(?:e|el|er)$/, endings: ['', 'n', 's'] },
  // Haus, Hauses, Häuser, Häusern; Kind, Kinder.
  { stem: /^.{3,}$/, endings: ['', 'es', 'er', 'ern'], bareIsNoun: Infinity, erWithUmlaut: true },
  // Kundin, Kundinnen.
  { stem: /^.{3,}$/, endings: ['in', 'innen'] },
  // wichtig, wichtige, wichtiger: after these endings `er` makes no noun.
  { stem: /^.{2,}(?:bar|haft|ig|isch|lich|los|sam)$/, endings: ['', 'e', 'em', 'en', 'er', 'es'] },
  // bestellen, bestellt, bestellte. A shorter stem would take `Mächte` for `machen`.
  { stem: /^.{4,}[^aeioudt]$/, endings: ['e', 'en', 't', 'te', 'ten'] },
  { stem: /^.{3,}[dt]$/, endings: ['e', 'en', 'et', 'ete', 'eten'] },
  { stem: /^.{3,}(?:el|er)$/, endings: ['n', 't', 'te', 'ten'] },
  // invoice, invoices; car, cars; Auto, Autos. Not `dies` for `die`.
  { stem: /^(?:.{2,}[^aeious]|.{3,}[aeiou])$/, endings: ['', 's'] },
  // box, boxes; match, matches.
  { stem: /^(?=.{3}).*(?:ch|sh|s|x|z)$/, endings: ['', 'es'] },
  // company, companies; copy, copied.
  { stem: /^.{2,}$/, endings: ['y', 'ies', 'ied'] },
  // work, worked, working; change, changed, changing. Not `string` for `str`.
  { stem: /^(?=.*[aeiouy]).{4,}$/, endings: ['', 's', 'ed', 'ing'] },
  { stem: /[aeiouy].*[^aeiou]$/, endings: ['e', 'es', 'ed', 'ing'] },
];

const LETTERS = /^\p{L}{4,}$/u;
const WORD_PART = /[\p{L}\p{M}\p{N}_]/u;
const CAPITAL = /^\p{Lu}/u;
const UMLAUT = /[äöü]|[aou]\u0308/i;
/** The last vowel of a stem could carry an umlaut. */
const TAKES_UMLAUT = /[aou][^aeiouy]*$/;

/** Whether the letter at a place belongs to a word; the letters of ASCII without a pattern, for a search asks this often. */
function inWord(folded: string, at: number): boolean {
  const code = folded.charCodeAt(at);
  return code < 0x80 ? (code >= 97 && code <= 122) || (code >= 48 && code <= 57) || code === 95 : at < folded.length && WORD_PART.test(folded.charAt(at));
}

/**
 * The forms of `typed`, folded, each with what the text must have. Forms that begin with `typed` are left out: a search
 * for a part of the text finds them by itself. `umlaut`: whether the word has one, where only its folded text is at hand.
 */
export function formsOf(typed: string, umlaut: boolean = UMLAUT.test(typed)): ReadonlyMap<string, Needs> {
  const word = foldText(typed);
  const forms = new Map<string, Needs>();
  for (const family of LETTERS.test(word) ? FAMILIES : []) {
    for (const ending of family.endings.filter((each) => word.endsWith(each))) {
      const stem = word.slice(0, word.length - ending.length);
      const needsUmlaut = family.erWithUmlaut === true && TAKES_UMLAUT.test(stem);
      if (!family.stem.test(stem) || (needsUmlaut && ending.startsWith('er') && !umlaut)) {
        continue;
      }
      for (const other of family.endings) {
        const form = stem + other;
        const bare = other === '' && stem.length <= (family.bareIsNoun ?? 0);
        const needs: Needs = bare ? 'capital' : needsUmlaut && other.startsWith('er') ? 'umlaut' : 'nothing';
        if (!form.startsWith(word) && (needs === 'nothing' || !forms.has(form))) {
          forms.set(form, needs);
        }
      }
    }
  }
  return forms;
}

/** The words of a query outside its quotation marks: only these are looked for in other forms. */
export const unquotedWords = (query: string): readonly string[] => query.replace(/"[^"]*(?:"|$)/g, ' ').split(/\s+/).filter((word) => word !== '');

/** The other forms of one word, looked for as whole words. */
export class WordForms {
  /** What all of them begin with: rules a text out cheaply. */
  private readonly beginning: string;

  constructor(private readonly forms: ReadonlyMap<string, Needs>) {
    this.beginning = [...forms.keys()].reduce((shared, form) => {
      let length = 0;
      while (length < shared.length && shared[length] === form[length]) {
        length++;
      }
      return shared.slice(0, length);
    });
  }

  mayStandIn(folded: string): boolean {
    return folded.includes(this.beginning);
  }

  /** Where they stand in a folded text; `written` gives a range of it as it is in the original. */
  *placesIn(folded: string, written: (from: number, to: number) => string): Generator<{ readonly from: number; readonly to: number }> {
    for (let from = folded.indexOf(this.beginning); from !== -1; from = folded.indexOf(this.beginning, from + 1)) {
      if (from > 0 && inWord(folded, from - 1)) {
        continue;
      }
      let to = from + this.beginning.length;
      while (inWord(folded, to)) {
        to++;
      }
      const needs = this.forms.get(folded.slice(from, to));
      if (needs === 'nothing' || (needs !== undefined && (needs === 'capital' ? CAPITAL : UMLAUT).test(written(from, to)))) {
        yield { from, to };
      }
    }
  }
}
