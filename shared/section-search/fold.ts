/**
 * Text as Search compares it: without accents, and in lower case unless the case counts. `cafe` finds `Café`, however the
 * é is written. Each character folds on its own to nothing (an accent that stands alone), to one character, or stays:
 * ß, ligatures and æ are letters of their own, and İ and i are one letter while ı is another. So a place in the folded
 * text always has one in the original.
 */

/**
 * Accents over and under a letter, and the signs that choose how a character is drawn. A stroke through it is no accent:
 * it makes ≠ of =.
 */
const ACCENTS = /[\u0300-\u0333\u0339-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\ufe20-\ufe2f\ufe0e\ufe0f]/gu;
const BEYOND_ASCII = /[^\0-\x7f]/gu;
const HAS_BEYOND_ASCII = /[^\0-\x7f]/u;

const foldedCased = new Map<string, string>();
const foldedLower = new Map<string, string>();

function foldChar(char: string, keepCase: boolean): string {
  const known = keepCase ? foldedCased : foldedLower;
  let folded = known.get(char);
  if (folded === undefined) {
    const cased = keepCase ? char : char.toLowerCase();
    const bare = cased.normalize('NFD').replace(ACCENTS, '');
    // More than one character is left of a syllable (한) or a letter with another mark (が): these stay as they are.
    folded = [...bare].length <= 1 ? bare : cased;
    if (!keepCase && folded === 'ς') {
      folded = 'σ';
    }
    known.set(char, folded);
  }
  return folded;
}

/** The folded text, for a comparison that needs no positions. */
export function foldText(text: string, keepCase = false): string {
  const bare = HAS_BEYOND_ASCII.test(text) ? text.replace(BEYOND_ASCII, (char) => foldChar(char, keepCase)) : text;
  return keepCase ? bare : bare.toLowerCase();
}

/** The only characters whose folded form takes more room are among these, the compatibility ideographs. */
const MAY_GROW = /[\uf900-\ufaff]/;

/** Whether each place of `folded` is the same place of `text`: nothing grew, so at equal length nothing shrank either. */
export const keepsPlaces = (text: string, folded: string): boolean => text.length === folded.length && !MAY_GROW.test(text);

export interface FoldedText {
  /** The same as `foldText` gives. */
  readonly text: string;
  /**
   * The original range a range of the folded text stands for. It ends where the next character begins, so the accents of
   * the last letter belong to it.
   */
  original(from: number, to: number): readonly [number, number];
}

export function foldWithPositions(text: string, keepCase = false): FoldedText {
  if (!HAS_BEYOND_ASCII.test(text)) {
    return { text: keepCase ? text : text.toLowerCase(), original: (from, to) => [from, to] };
  }
  let folded = '';
  /** For each unit of the folded text where its character begins in the original. */
  const starts: number[] = [];
  let at = 0;
  for (const char of text) {
    const unit = char < '\x80' ? (keepCase ? char : char.toLowerCase()) : foldChar(char, keepCase);
    for (let i = 0; i < unit.length; i++) {
      starts.push(at);
    }
    folded += unit;
    at += char.length;
  }
  starts.push(text.length);
  return { text: folded, original: (from, to) => [starts[from]!, starts[to]!] };
}
