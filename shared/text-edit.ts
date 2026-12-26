/**
 * Exact text replacement as a model asks for it (ADR-0071): a list of
 * `{ oldText, newText }` edits applied to one text, all or none. Pure.
 *
 * An edit's `oldText` must occur EXACTLY ONCE (unless it says
 * `replaceAll`) — that is what makes the format safe to apply without a
 * human reading a diff first: text that is not there, or that is there
 * twice, is refused instead of guessed at. Edits apply in order, so a
 * later one may build on an earlier one's replacement.
 *
 * The refusals are written for the model: each names the edit and what
 * to change about it.
 */

import { passageLabel, replacePassage, type PassageName } from './text-passage';

export interface TextEdit {
  oldText: string;
  newText: string;
  replaceAll?: boolean;
}

/** An edit that names its passage instead of copying it (`text-passage.ts`). */
export interface NamedEdit {
  passage: PassageName;
  newText: string;
}

export type AnyEdit = TextEdit | NamedEdit;

export type TextEditResult =
  | {
      ok: true;
      text: string;
      /** How many places were replaced, over all edits. */
      replacements: number;
      /** The 1-based line of every replacement, in the text it was found in, ascending. */
      lines: number[];
      /** What each named passage held: its first and last words and its length. */
      passages: string[];
    }
  | { ok: false; error: string };

const QUOTE_LIMIT = 80;

function quote(text: string): string {
  const line = text.split('\n', 1)[0] ?? '';
  return JSON.stringify(line.length > QUOTE_LIMIT ? `${line.slice(0, QUOTE_LIMIT)}…` : line);
}

function lineOfIndex(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
    }
  }
  return line;
}

function occurrences(text: string, find: string): number[] {
  const at: number[] = [];
  let index = text.indexOf(find);
  while (index !== -1) {
    at.push(index);
    index = text.indexOf(find, index + find.length);
  }
  return at;
}

/**
 * Why `find` is not in `text`, as far as that can be told cheaply: the
 * usual cause is whitespace (indentation, a trailing space, a blank line)
 * or line numbers copied from a numbered listing. A line that is CLOSE to
 * one of `find`'s lines (the model rephrased or dropped a character when
 * quoting from memory) is answered with the file's own text, so the model
 * can re-copy it in one step instead of guessing again.
 */
function missHint(text: string, find: string): string {
  if (/^\s*\d+[:|]\s/m.test(find) && !/^\s*\d+[:|]\s/m.test(text)) {
    return ' It looks like it carries the line numbers of a listing — send the text without them.';
  }
  const squeeze = (value: string): string => value.replace(/\s+/g, ' ').trim();
  if (squeeze(find) !== '' && squeeze(text).includes(squeeze(find))) {
    return ' The words are there, but spaces or line breaks differ — copy the text exactly as the file has it.';
  }
  const near = closestLine(text, find);
  if (near !== null) {
    return ` The closest text in the file is at line ${near.number}: ${quoteLong(near.line)} — copy old_text from that line exactly, character for character.`;
  }
  return ' Read the file again and copy the text exactly; it may have changed.';
}

const CLOSE_ENOUGH = 0.6;
const HINT_QUOTE_LIMIT = 240;

interface NearLine {
  number: number;
  line: string;
}

/**
 * The file line most similar to one of `find`'s lines, quoted FOR the
 * model — never applied. Dice coefficient over character bigrams; a
 * single dropped or changed letter still scores far above unrelated
 * lines. `null` when nothing is close enough to be worth quoting.
 */
function closestLine(text: string, find: string): NearLine | null {
  const wanted = find.split('\n').filter((line) => line.trim() !== '');
  if (wanted.length === 0) {
    return null;
  }
  const lines = text.split('\n');
  let best: NearLine | null = null;
  let bestScore = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === '') {
      continue;
    }
    for (const want of wanted) {
      const score = dice(lines[i], want);
      if (score >= CLOSE_ENOUGH && score > bestScore) {
        best = { number: i + 1, line: lines[i] };
        bestScore = score;
      }
    }
  }
  return best;
}

/** Dice coefficient over character bigrams, 0 to 1. */
function dice(a: string, b: string): number {
  const grams = (value: string): string[] => {
    const out: string[] = [];
    for (let i = 0; i + 1 < value.length; i++) {
      out.push(value.slice(i, i + 2));
    }
    return out;
  };
  const ga = grams(a);
  const gb = grams(b);
  if (ga.length === 0 || gb.length === 0) {
    return 0;
  }
  const counts = new Map<string, number>();
  for (const g of ga) {
    counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  let hits = 0;
  for (const g of gb) {
    const left = counts.get(g) ?? 0;
    if (left > 0) {
      hits++;
      counts.set(g, left - 1);
    }
  }
  return (2 * hits) / (ga.length + gb.length);
}

/** Like `quote`, but generous: the model is meant to re-copy from it. */
function quoteLong(line: string): string {
  return JSON.stringify(line.length > HINT_QUOTE_LIMIT ? `${line.slice(0, HINT_QUOTE_LIMIT)}…` : line);
}

/** What one edit makes of the text, or why it does not fit. */
type OneEdit = { readonly ok: true; readonly text: string; readonly at: readonly number[]; readonly passage?: string } | { readonly ok: false; readonly error: string };

function applyNamed(work: string, edit: NamedEdit, label: string, given: string | undefined): OneEdit {
  if (given === undefined) {
    return { ok: false, error: `Error: ${label} names a passage of a file you were not given in this request, so nothing was changed. Read it with vault_read first, or give old_text.` };
  }
  const done = replacePassage(given, work, edit.passage, edit.newText);
  return done.ok ? { ok: true, text: done.text, at: [done.from], passage: passageLabel(done.old) } : { ok: false, error: `Error: ${label}: ${done.error} Nothing was changed.` };
}

function applyExact(work: string, edit: TextEdit, label: string): OneEdit {
  if (edit.oldText === '') {
    return {
      ok: false,
      error: `Error: ${label} has an empty old_text — nothing was changed. Give the text to replace; to add to the end of a file use vault_write with mode "append".`,
    };
  }
  if (edit.oldText === edit.newText) {
    return {
      ok: false,
      error: `Error: ${label} replaces ${quote(edit.oldText)} with the same text — nothing was changed.`,
    };
  }
  const found = occurrences(work, edit.oldText);
  if (found.length === 0) {
    return {
      ok: false,
      error: `Error: ${label}: old_text ${quote(edit.oldText)} was not found — nothing was changed.${missHint(work, edit.oldText)}`,
    };
  }
  if (found.length > 1 && edit.replaceAll !== true) {
    return {
      ok: false,
      error: `Error: ${label}: old_text ${quote(edit.oldText)} occurs ${found.length} times (lines ${found
        .map((at) => lineOfIndex(work, at))
        .join(', ')}) — nothing was changed. Add surrounding lines so it matches once, or set replace_all to change every occurrence.`,
    };
  }
  return { ok: true, text: work.split(edit.oldText).join(edit.newText), at: found };
}

/**
 * Applies `edits` to `text`, all or none. Both are expected with `\n` line ends. `given`: the text the model was
 * given, where the passages it names are looked up.
 */
export function applyTextEdits(text: string, edits: readonly AnyEdit[], given?: string): TextEditResult {
  if (edits.length === 0) {
    return { ok: false, error: 'Error: no edits were given — pass at least one.' };
  }
  let work = text;
  const lines: number[] = [];
  const passages: string[] = [];
  for (const [i, edit] of edits.entries()) {
    const label = edits.length === 1 ? 'The edit' : `Edit ${i + 1}`;
    const done = 'passage' in edit ? applyNamed(work, edit, label, given) : applyExact(work, edit, label);
    if (!done.ok) {
      return done;
    }
    lines.push(...done.at.map((at) => lineOfIndex(work, at)));
    passages.push(...(done.passage === undefined ? [] : [done.passage]));
    work = done.text;
  }
  return { ok: true, text: work, replacements: lines.length, lines: [...lines].sort((a, b) => a - b), passages };
}
