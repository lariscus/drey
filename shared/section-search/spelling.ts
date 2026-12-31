/**
 * German umlauts and ß written out: what is typed as `Ueberweisung` also finds *Überweisung*, and the other way round.
 * The written-out form is tried beside the plain fold, only for a typed word that could mean it, and only a real umlaut
 * or ß of the text is written out: `blue` finds no plain *blu*.
 */
import { foldText, foldWithPositions } from './fold.js';

/** A folded text with its way back to the original. `inside`: whether a place parts the two letters of one umlaut. */
export interface Folded {
  readonly text: string;
  original(from: number, to: number): readonly [number, number];
  inside?(at: number): boolean;
}

export interface TypedWord {
  /** As `foldText` gives it. */
  readonly plain: string;
  /** With umlauts and ß written out; null where the word has neither them nor their two letters. */
  readonly spelled: string | null;
  /** A part of `spelled` that the plain fold of a matching text holds too: what rules a text out cheaply. */
  readonly anchor: string;
}

const MAY_BE_SPELLED = /ae|oe|ue|ss|[äöüßẞ]/i;
const HAS_UMLAUT = /[äöüÄÖÜßẞ\u0308]/;
const UMLAUTS = /([aouAOU])\u0308|[äöüÄÖÜßẞ]/g;
const BASE: Readonly<Record<string, string>> = { ä: 'a', ö: 'o', ü: 'u', Ä: 'A', Ö: 'O', Ü: 'U' };

/** The two letters for one umlaut or ß; a capital before a capital gives two capitals, as in `UEBER`. */
function writtenOut(found: string, base: string | undefined, next: string): string {
  if (found === 'ß' || found === 'ẞ') {
    return found === 'ß' ? 'ss' : 'SS';
  }
  const letter = base ?? BASE[found]!;
  return letter + (letter !== letter.toLowerCase() && /\p{Lu}/u.test(next) ? 'E' : 'e');
}

export function typedWord(typed: string, keepCase = false): TypedWord {
  const plain = foldText(typed, keepCase);
  const composed = typed.normalize('NFC');
  if (!MAY_BE_SPELLED.test(composed)) {
    return { plain, spelled: null, anchor: '' };
  }
  const spelled = spelledText(composed, keepCase);
  // An s at the edge of a part may be half of a ß.
  const parts = spelled.toLowerCase().split(/ae|oe|ue|s{2,}/).map((part) => part.replace(/^s+|s+$/g, ''));
  return { plain, spelled, anchor: parts.reduce((longest, part) => (part.length > longest.length ? part : longest), '') };
}

/** Whether a text has anything to write out. */
export const hasUmlaut = (text: string): boolean => HAS_UMLAUT.test(text);

/** Whether writing out can find more than the plain fold: the typed word had something to write out, or the text has. */
export const readsSpelled = (text: string, { plain, spelled }: TypedWord): boolean => spelled !== null && (spelled !== plain || hasUmlaut(text));

/** The folded text with umlauts and ß written out, for a look that needs no positions. */
export function spelledText(text: string, keepCase = false): string {
  const written = text.replace(UMLAUTS, (found: string, base: string | undefined, at: number) => writtenOut(found, base, text.charAt(at + found.length)));
  return foldText(written, keepCase);
}

export function spelledWithPositions(text: string, keepCase = false): Folded {
  let written = '';
  /** For each unit of `written` where its character begins in the original. */
  const starts: number[] = [];
  /** The places in `written` between the two letters of one umlaut. */
  const halves = new Set<number>();
  let done = 0;
  const copy = (to: number): void => {
    written += text.slice(done, to);
    for (; done < to; done++) {
      starts.push(done);
    }
  };
  for (const match of text.matchAll(UMLAUTS)) {
    copy(match.index);
    halves.add(written.length + 1);
    written += writtenOut(match[0], match[1], text.charAt(match.index + match[0].length));
    starts.push(match.index, match.index);
    done = match.index + match[0].length;
  }
  copy(text.length);
  starts.push(text.length);
  const folded = foldWithPositions(written, keepCase);
  return {
    text: folded.text,
    original: (from, to) => {
      const [first, last] = folded.original(from, to);
      return [starts[first]!, starts[last]!];
    },
    inside: (at) => halves.has(folded.original(at, at)[0]),
  };
}

/** The range of `text` that a typed text stands for, and whether only writing out umlauts found it. */
export function findTyped(text: string, typed: string): { readonly from: number; readonly to: number; readonly spelled: boolean } | null {
  const word = typedWord(typed);
  const at = foldText(text).indexOf(word.plain);
  if (at >= 0) {
    const [from, to] = word.plain === '' ? [0, 0] : foldWithPositions(text).original(at, at + word.plain.length);
    return { from, to, spelled: false };
  }
  if (word.spelled === null || !readsSpelled(text, word)) {
    return null;
  }
  const folded = spelledWithPositions(text);
  let start = folded.text.indexOf(word.spelled);
  while (start >= 0 && folded.inside!(start)) {
    start = folded.text.indexOf(word.spelled, start + 1);
  }
  if (start < 0) {
    return null;
  }
  const end = start + word.spelled.length;
  const [from, to] = folded.original(start, folded.inside!(end) ? end + 1 : end);
  return { from, to, spelled: true };
}

/** Where a typed text stands in `text`, as a range of `text`: what a list marks. Null when it does not. */
export function foldedRange(text: string, typed: string): readonly [number, number] | null {
  const found = findTyped(text, typed);
  return found === null || found.from === found.to ? null : [found.from, found.to];
}
