import { foldText, foldWithPositions, keepsPlaces, type FoldedText } from './fold.js';
import { readsSpelled, spelledText, spelledWithPositions, typedWord, type Folded, type TypedWord } from './spelling.js';
import { formsOf, WordForms } from './word-forms.js';

/** A range of a text, end excluded. */
export interface Span {
  readonly from: number;
  readonly to: number;
}

/** A place of a word. `form`: another form of it stands there. */
export interface WordPlace extends Span {
  readonly form?: true;
}

/** Whether all words stand in a text as they were typed, or one of them only in another form. */
export type FoundAs = 'typed' | 'form';

/** How plain words are compared. */
export interface WordMode {
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
  /** The words that are also looked for in other forms, neither with the case nor as whole words. Absent: none. */
  readonly forms?: readonly string[];
}

/** A whole word neither follows nor precedes one of these. */
const WORD_CHAR = /[\p{L}\p{M}\p{N}_]/u;
const PICTURE = /\p{Extended_Pictographic}/u;
/** What makes another sign of the one before it: a skin tone, a key's frame, a flag's tags, a stroke, a kana's voicing. */
const CHANGES_THE_LAST = /[\u{1f3fb}-\u{1f3ff}\u0334-\u0338\u20e3\u{e0020}-\u{e007f}\u3099\u309a]/u;
const FLAG_LETTER = /[\u{1f1e6}-\u{1f1ff}]/u;
const JOINER = '\u200d';

const charAt = (text: string, at: number): string => (at < text.length ? String.fromCodePoint(text.codePointAt(at)!) : '');

function charBefore(text: string, at: number): string {
  const low = text.charCodeAt(at - 1);
  const pair = at > 1 && low >= 0xdc00 && low <= 0xdfff;
  return at === 0 ? '' : charAt(text, pair ? at - 2 : at - 1);
}

/** Whether the place lies inside one drawn character: between the parts of an emoji, a flag, a key or a kana. */
function cutsOneCharacter(text: string, at: number): boolean {
  const after = charAt(text, at);
  const before = charBefore(text, at);
  if (after === '' || before === '') {
    return false;
  }
  if (CHANGES_THE_LAST.test(after)) {
    return true;
  }
  if (after === JOINER) {
    return PICTURE.test(charAt(text, at + 1));
  }
  if (before === JOINER) {
    return PICTURE.test(after);
  }
  if (!FLAG_LETTER.test(after) || !FLAG_LETTER.test(before)) {
    return false;
  }
  let letters = 0;
  for (let i = at; FLAG_LETTER.test(charBefore(text, i)); i -= 2) {
    letters++;
  }
  return letters % 2 === 1;
}

/** Where `word` stands next in a folded text, from `start` on; null when nowhere. Both are folded the same way. */
function nextIn(folded: Folded | string, word: string, wholeWord: boolean, start: number): Span | null {
  const { text, inside } = typeof folded === 'string' ? { text: folded, inside: undefined } : folded;
  for (let at = text.indexOf(word, start); at !== -1; at = text.indexOf(word, at + 1)) {
    // A match does not begin in the middle of a written-out umlaut; one that ends there takes the whole letter.
    const end = at + word.length + (inside?.(at + word.length) === true ? 1 : 0);
    const inWord = wholeWord && (WORD_CHAR.test(charBefore(text, at)) || WORD_CHAR.test(charAt(text, end)));
    if (inside?.(at) !== true && !inWord && !cutsOneCharacter(text, at) && !cutsOneCharacter(text, end)) {
      return { from: at, to: end };
    }
  }
  return null;
}

/** Whether a text folded without its case can hold the word at all. */
const mayHold = (folded: string, word: TypedWord): boolean => folded.includes(word.plain) || (word.spelled !== null && folded.includes(word.anchor));

/** The words of a query as they are looked for: folded, each once, none empty. */
export class Words {
  /** Folded without their case, to be held against the text the index keeps. */
  private readonly lower: readonly TypedWord[];
  private readonly words: readonly TypedWord[];
  /** The other forms of a word, by its folded text. */
  private readonly forms = new Map<string, WordForms>();

  /** `typed` as one text is parted at white space; a list is taken as it is, a phrase staying whole. */
  constructor(
    typed: string | readonly string[],
    private readonly mode: WordMode,
  ) {
    const list = typeof typed === 'string' ? typed.split(/\s+/) : typed;
    const folded = (keepCase: boolean): TypedWord[] => {
      const all = list.map((word) => typedWord(word, keepCase)).filter((word) => word.plain !== '');
      return [...new Map(all.map((word) => [`${word.plain}\n${word.spelled ?? ''}`, word])).values()];
    };
    this.lower = folded(false);
    this.words = mode.caseSensitive ? folded(true) : this.lower;
    for (const word of mode.caseSensitive || mode.wholeWord ? [] : (mode.forms ?? [])) {
      const forms = formsOf(word);
      if (forms.size > 0) {
        this.forms.set(foldText(word), new WordForms(forms));
      }
    }
  }

  get none(): boolean {
    return this.words.length === 0;
  }

  /** Whether each word stands somewhere in the text. `folded` is the text without its case, where it is at hand. */
  allIn(text: () => string, folded: string = foldText(text())): boolean {
    const { caseSensitive, wholeWord } = this.mode;
    // Without the case first: that text is at hand, and most sections end here.
    if (!this.lower.every((word) => mayHold(folded, word))) {
      return false;
    }
    if (!caseSensitive && this.words.every((word) => nextIn(folded, word.plain, wholeWord, 0) !== null)) {
      return true;
    }
    const original = text();
    const plain = caseSensitive ? foldText(original, true) : folded;
    return this.words.every((word) => nextIn(plain, word.plain, wholeWord, 0) !== null || this.spelledIn(original, word));
  }

  /** The same with room for other forms; null when a word is missing. */
  foundIn(text: () => string, folded: string = foldText(text())): FoundAs | null {
    if (this.forms.size === 0) {
      return this.allIn(text, folded) ? 'typed' : null;
    }
    const may = (word: TypedWord): boolean => mayHold(folded, word) || this.forms.get(word.plain)?.mayStandIn(folded) === true;
    if (!this.lower.every(may)) {
      return null;
    }
    const original = text();
    // One or two letters are looked at, so the table of all places is made only where the places differ.
    let positions: Pick<FoldedText, 'original'> | undefined;
    const places = (): Pick<FoldedText, 'original'> => (keepsPlaces(original, folded) ? { original: (from, to) => [from, to] } : foldWithPositions(original));
    const written = (from: number, to: number): string => original.slice(...(positions ??= places()).original(from, to));
    let as: FoundAs = 'typed';
    for (const word of this.lower) {
      if (nextIn(folded, word.plain, false, 0) !== null || (mayHold(folded, word) && this.spelledIn(original, word))) {
        continue;
      }
      if (this.forms.get(word.plain)?.placesIn(folded, written).next().done !== false) {
        return null;
      }
      as = 'form';
    }
    return as;
  }

  private spelledIn(text: string, word: TypedWord): boolean {
    const { caseSensitive, wholeWord } = this.mode;
    const { spelled } = word;
    if (spelled === null || !readsSpelled(text, word) || !spelledText(text, caseSensitive).includes(spelled)) {
      return false;
    }
    return nextIn(spelledWithPositions(text, caseSensitive), spelled, wholeWord, 0) !== null;
  }

  /**
   * Every place of every word in the original text, in order; of two that overlap the first stays, then the longer. Another
   * form gives way to a word as it was typed.
   */
  placesIn(text: string): WordPlace[] {
    const { caseSensitive, wholeWord } = this.mode;
    const places: Span[] = [];
    const take = (folded: Folded, word: string): void => {
      for (let found = nextIn(folded, word, wholeWord, 0); found !== null; found = nextIn(folded, word, wholeWord, found.to)) {
        const [from, to] = folded.original(found.from, found.to);
        places.push({ from, to });
      }
    };
    const plain = foldWithPositions(text, caseSensitive);
    const spelled = this.words.some((word) => readsSpelled(text, word)) ? spelledWithPositions(text, caseSensitive) : null;
    for (const word of this.words) {
      take(plain, word.plain);
      if (spelled !== null && word.spelled !== null) {
        take(spelled, word.spelled);
      }
    }
    const typed = withoutOverlaps(places);
    const forms = this.words.flatMap((word): WordPlace[] =>
      [...(this.forms.get(word.plain)?.placesIn(plain.text, (from, to) => text.slice(...plain.original(from, to))) ?? [])].map(({ from, to }) => {
        const [start, end] = plain.original(from, to);
        return { from: start, to: end, form: true };
      }),
    );
    return forms.length === 0 ? typed : withoutOverlaps([...typed, ...forms.filter((form) => !typed.some((word) => word.from < form.to && form.from < word.to))]);
  }
}

export function withoutOverlaps<T extends Span>(places: readonly T[]): T[] {
  const kept: T[] = [];
  for (const place of [...places].sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (place.from >= (kept.at(-1)?.to ?? 0)) {
      kept.push(place);
    }
  }
  return kept;
}

/** Every match of a pattern with something in it: a match of nothing cannot be shown. The pattern carries `g`. */
export function patternPlaces(pattern: RegExp, text: string): Span[] {
  const places: Span[] = [];
  for (const match of text.matchAll(pattern)) {
    if (match[0] !== '') {
      places.push({ from: match.index, to: match.index + match[0].length });
    }
  }
  return places;
}
