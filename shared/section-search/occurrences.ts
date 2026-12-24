import { foldText, foldWithPositions } from './fold.js';

/** A range of a text, end excluded. */
export interface Span {
  readonly from: number;
  readonly to: number;
}

/** How plain words are compared. */
export interface WordMode {
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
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

/** Where `word` stands next in a folded text, from `start` on; -1 when nowhere. Both are folded the same way. */
function nextIn(folded: string, word: string, wholeWord: boolean, start: number): number {
  for (let at = folded.indexOf(word, start); at !== -1; at = folded.indexOf(word, at + 1)) {
    const end = at + word.length;
    const inWord = wholeWord && (WORD_CHAR.test(charBefore(folded, at)) || WORD_CHAR.test(charAt(folded, end)));
    if (!inWord && !cutsOneCharacter(folded, at) && !cutsOneCharacter(folded, end)) {
      return at;
    }
  }
  return -1;
}

/** The words of a query as they are looked for: folded, each once, none empty. */
export class Words {
  /** Folded without their case, to be held against the text the index keeps. */
  private readonly lower: readonly string[];
  private readonly words: readonly string[];

  constructor(
    text: string,
    private readonly mode: WordMode,
  ) {
    const typed = text.split(/\s+/);
    const folded = (keepCase: boolean): string[] => [...new Set(typed.map((word) => foldText(word, keepCase)).filter((word) => word !== ''))];
    this.lower = folded(false);
    this.words = mode.caseSensitive ? folded(true) : this.lower;
  }

  get none(): boolean {
    return this.words.length === 0;
  }

  /** Whether each word stands somewhere in the text. `folded` is the text without its case, where it is at hand. */
  allIn(text: () => string, folded: string = foldText(text())): boolean {
    const { caseSensitive, wholeWord } = this.mode;
    if (!caseSensitive) {
      return this.lower.every((word) => nextIn(folded, word, wholeWord, 0) !== -1);
    }
    // Without the case first: that text is at hand, and most sections end here.
    if (!this.lower.every((word) => folded.includes(word))) {
      return false;
    }
    const cased = foldText(text(), true);
    return this.words.every((word) => nextIn(cased, word, wholeWord, 0) !== -1);
  }

  /** Every place of every word in the original text, in order; of two that overlap the first stays, then the longer. */
  placesIn(text: string): Span[] {
    const folded = foldWithPositions(text, this.mode.caseSensitive);
    const places: Span[] = [];
    for (const word of this.words) {
      for (let at = nextIn(folded.text, word, this.mode.wholeWord, 0); at !== -1; at = nextIn(folded.text, word, this.mode.wholeWord, at + word.length)) {
        const [from, to] = folded.original(at, at + word.length);
        places.push({ from, to });
      }
    }
    return withoutOverlaps(places);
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
