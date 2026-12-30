import { align } from './align';
import type { Fate, Run } from './changed-page';
import { compare } from './longest-common';

/** Two texts as one. */
export interface ComparedText {
  readonly runs: readonly Run[];
  /** How many of the words stay. */
  readonly kept: number;
}

/** Below this share of words that stay it is another text, not a changed one. */
export const LIKE = 0.45;
/** So few words between two changes are read more easily as part of them. */
const ISLAND = 2;

/** The words, the spaces and the signs, each as a run of its own. */
export const wordsOf = (runs: readonly Run[]): readonly Run[] => runs.flatMap((run) => (run.look === 'code' ? [run] : (run.text.match(/\s+|[\p{L}\p{N}_'-]+|[^\s\p{L}\p{N}_'-]/gu) ?? []).map((text) => ({ ...run, text }))));
const isWord = ({ text }: Run): boolean => /[\p{L}\p{N}]/u.test(text);
const isSpace = ({ text, look }: Run): boolean => look !== 'code' && text.trim() === '';
const keyOf = ({ text, look, href }: Run): string => `${look} ${href ?? ''} ${text}`;
const fated = (runs: readonly Run[], fate: Fate): readonly Run[] => runs.map((run) => ({ ...run, fate }));

export const countWords = (runs: readonly Run[]): number => wordsOf(runs).filter(isWord).length;

/**
 * Sentence by sentence, and word by word in the ones that became each other. A sentence of which too little stays goes and
 * comes as a whole, for single words left standing in it say nothing. What goes stands before what comes in its place.
 */
export function compareTexts(before: readonly Run[], after: readonly Run[]): ComparedText {
  const parts: ComparedText[] = [];
  let [gone, come]: [Sentence[], Sentence[]] = [[], []];
  const settle = (): void => {
    parts.push(...align(gone, come, (a, b) => changed(a.flat(), b.flat())?.kept ?? 0, true).map((step) => {
      const [old, planned] = [step.before.flat(), step.after.flat()];
      return changed(old, planned) ?? { runs: [...fated(old, 'gone'), ...fated(planned, 'new')], kept: 0 };
    }));
    [gone, come] = [[], []];
  };
  for (const one of compare(sentencesOf(wordsOf(before)), sentencesOf(wordsOf(after)), sentenceKey)) {
    if (one.fate === 'same') {
      settle();
      parts.push(compareSentence(one.before, one.after));
    } else if (one.fate === 'gone') {
      gone.push(one.before);
    } else {
      come.push(one.after);
    }
  }
  settle();
  return { runs: joinLooks(parts.flatMap(({ runs }) => runs)), kept: parts.reduce((sum, { kept }) => sum + kept, 0) };
}

/** Its words, and the space behind it. */
type Sentence = readonly Run[];

/** Where the space behind a sentence begins. */
const endOf = (words: Sentence): number => words.length - (words.length > 0 && isSpace(words.at(-1)!) ? 1 : 0);
const sentenceKey = (words: Sentence): string => words.slice(0, endOf(words)).map(keyOf).join('');

/** A sentence ends at its sign when a space and a new beginning follow; the points of `e.g. Drey` end none. */
function sentencesOf(words: readonly Run[]): readonly Sentence[] {
  const sentences: Run[][] = [[]];
  words.forEach((word, at) => {
    sentences.at(-1)!.push(word);
    if (isSpace(word) && endsSentence(words, at) && beginsSentence(words[at + 1])) {
      sentences.push([]);
    }
  });
  return sentences.filter((sentence) => sentence.length > 0);
}

function endsSentence(words: readonly Run[], space: number): boolean {
  let at = space - 1;
  while (at > 0 && words[at]!.look !== 'code' && /^["'”’)\]]$/.test(words[at]!.text)) {
    at--;
  }
  const [sign, last] = [words[at], words[at - 1]];
  return sign !== undefined && last !== undefined && sign.look !== 'code' && /^[.!?]$/.test(sign.text) && (last.look === 'code' || !/^\p{L}$/u.test(last.text));
}

const beginsSentence = (word: Run | undefined): boolean => word !== undefined && (word.look === 'code' || /^["'“„‘([\p{Lu}\p{N}]/u.test(word.text));

/** The words of two sentences as one; null where they are not the same one any more. */
function changed(before: readonly Run[], after: readonly Run[]): ComparedText | null {
  const [a, b] = [before, after].map((words) => words.filter(isWord).map(keyOf));
  const [fewer, more] = [Math.min(a!.length, b!.length), Math.max(a!.length, b!.length)];
  // A sentence that only got longer or shorter is still the same one.
  const isEnough = (kept: number): boolean => kept > 0 && (kept === fewer || kept / more >= LIKE);
  // No more can stay than both have, wherever it stands: that is counted much faster than compared.
  if (!isEnough(inBoth(a!, b!))) {
    return null;
  }
  const compared = compareSentence(before, after);
  return isEnough(compared.kept) ? compared : null;
}

function inBoth(a: readonly string[], b: readonly string[]): number {
  const left = new Map<string, number>();
  a.forEach((key) => left.set(key, (left.get(key) ?? 0) + 1));
  return b.filter((key) => {
    const count = left.get(key) ?? 0;
    left.set(key, count - 1);
    return count > 0;
  }).length;
}

/** The space behind it can come or go without the sentence, and is no word of it. */
function compareSentence(before: Sentence, after: Sentence): ComparedText {
  const [a, b] = [endOf(before), endOf(after)];
  const [text, space] = [compareWords(before.slice(0, a), after.slice(0, b)), compareWords(before.slice(a), after.slice(b))];
  return { runs: [...text.runs, ...space.runs], kept: text.kept };
}

interface Part {
  readonly same: boolean;
  readonly gone: Run[];
  readonly come: Run[];
}

function compareWords(before: readonly Run[], after: readonly Run[]): ComparedText {
  const parts: Part[] = [];
  for (const word of compare(before, after, keyOf)) {
    const same = word.fate === 'same';
    if (parts.at(-1)?.same !== same) {
      parts.push({ same, gone: [], come: [] });
    }
    const part = parts.at(-1)!;
    if (word.fate !== 'new') {
      part.gone.push(word.before);
    }
    if (word.fate !== 'gone') {
      part.come.push(word.after);
    }
  }
  const joined = withoutIslands(parts);
  return {
    runs: joinLooks(joined.flatMap(({ same, gone, come }) => (same ? fated(come, 'same') : [...fated(gone, 'gone'), ...fated(come, 'new')]))),
    kept: joined.filter(({ same }) => same).reduce((sum, { come }) => sum + come.filter(isWord).length, 0),
  };
}

function withoutIslands(parts: readonly Part[]): readonly Part[] {
  const joined: Part[] = [];
  parts.forEach((part, i) => {
    const island = part.same && i > 0 && i < parts.length - 1 && part.come.filter(isWord).length <= ISLAND && !part.come.some(({ look }) => look === 'code');
    const last = joined.at(-1);
    if (last !== undefined && !last.same && (island || !part.same)) {
      last.gone.push(...part.gone);
      last.come.push(...part.come);
    } else {
      joined.push({ same: part.same, gone: [...part.gone], come: [...part.come] });
    }
  });
  return joined;
}

function joinLooks(runs: readonly Run[]): readonly Run[] {
  const joined: Run[] = [];
  for (const run of runs) {
    const last = joined.at(-1);
    if (last !== undefined && last.look === run.look && last.href === run.href && last.fate === run.fate && run.look !== 'code') {
      joined[joined.length - 1] = { ...last, text: last.text + run.text };
    } else {
      joined.push(run);
    }
  }
  return joined;
}
