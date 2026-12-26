/**
 * A passage a model names instead of copying it (ADR-0071): a table cell by its row and column, any other passage by
 * its first and last words. The name is looked up in the text the model was given and must fit one passage inside
 * one paragraph or cell. The program takes the whole old passage from there and asks for it unchanged, exactly once, in
 * the text as it is now: a name that fits somewhere else by now changes nothing.
 */

export type PassageName =
  | { readonly kind: 'words'; readonly startsWith: string; readonly endsWith: string }
  | { readonly kind: 'cell'; readonly row: string; readonly column: string };

/** Offsets `[from, to)`. */
interface Span {
  readonly from: number;
  readonly to: number;
}

/** A named passage in the text of now: where it stands, what stands there and what goes in. */
export interface FoundPassage extends Span {
  readonly old: string;
  readonly put: string;
}

export type PassageSearch = ({ readonly ok: true } & FoundPassage) | { readonly ok: false; readonly error: string };

/** Finds the passage `name` means in `given` in the text of now; the refusals are written for the model. */
export function findPassage(given: string, now: string, name: PassageName, newText: string): PassageSearch {
  const found = name.kind === 'words' ? spansOfWords(given, name) : spansOfCell(given, name);
  if (found.length !== 1) {
    return { ok: false, error: found.length === 0 ? missing(given, name) : several(given, name, found) };
  }
  const span = found[0]!;
  const old = given.slice(span.from, span.to);
  const stands = startsOf(now, given, span, name.kind === 'cell');
  // The same row in another table: which of the two is meant cannot be told once one of them has changed.
  if (stands.length > 1 || startsOf(given, given, span, name.kind === 'cell').length > 1) {
    return { ok: false, error: 'that passage stands there more than once. Use old_text with a neighbouring line instead.' };
  }
  if (stands.length === 0) {
    return { ok: false, error: `the passage has changed since you were given the text. ${presentPassage(now, name)}` };
  }
  const row = lineAround(given, span);
  const put = ROW.test(given.slice(row.from, row.to)) ? asCell(newText) : newText;
  if (put === old) {
    return { ok: false, error: 'new_text is what stands there already.' };
  }
  return { ok: true, from: stands[0]!, to: stands[0]! + old.length, old, put };
}

/** Where the passage starts in `text`, for each time it stands there. A cell is found by its whole row: equal cells are common. */
function startsOf(text: string, given: string, span: Span, byRow: boolean): number[] {
  if (byRow) {
    const row = lineAround(given, span);
    const line = given.slice(row.from, row.to);
    return linesOf(text).flatMap((one) => (one.text === line ? [one.from + span.from - row.from] : []));
  }
  const passage = given.slice(span.from, span.to);
  const starts: number[] = [];
  for (let at = text.indexOf(passage); at >= 0; at = text.indexOf(passage, at + 1)) {
    starts.push(at);
  }
  return starts;
}

/** A passage in the words of an answer: whole when it is short, else its first and last words. */
export function passageLabel(text: string): string {
  const words = text.trim().split(/\s+/);
  const shown = words.length > 8 ? `${words.slice(0, 4).join(' ')} … ${words.slice(-3).join(' ')}` : words.join(' ');
  return `"${shown}" (${text.length} characters)`;
}

const ROW = /^\s*\|/;
const RULE_ROW = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const STARTS_BLOCK = /^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s|```|~~~|>)/;

function linesOf(text: string): (Span & { readonly text: string })[] {
  let from = 0;
  return text.split('\n').map((line) => {
    const span = { from, to: from + line.length, text: line };
    from += line.length + 1;
    return span;
  });
}

/** The paragraphs and table cells of a text: what one passage may lie in. */
function blocksOf(text: string): Span[] {
  const blocks: Span[] = [];
  let open: Span | null = null;
  const close = (): void => {
    if (open !== null) {
      blocks.push(open);
      open = null;
    }
  };
  for (const line of linesOf(text)) {
    if (line.text.trim() === '' || ROW.test(line.text)) {
      close();
      blocks.push(...(ROW.test(line.text) ? cellsOf(line) : []));
    } else if (open === null || STARTS_BLOCK.test(line.text)) {
      close();
      open = { from: line.from, to: line.to };
    } else {
      open = { from: open.from, to: line.to };
    }
  }
  close();
  return blocks;
}

/** The cells of a row, each without the spaces around its text. */
function cellsOf(line: Span & { readonly text: string }): Span[] {
  const bars: number[] = [];
  for (let i = 0; i < line.text.length; i++) {
    if (line.text[i] === '\\') {
      i++;
    } else if (line.text[i] === '|') {
      bars.push(i);
    }
  }
  const ends = line.text.trimEnd().endsWith('|') && bars.length > 1 ? bars : [...bars, line.text.length];
  return ends.slice(0, -1).map((bar, i) => {
    const raw = line.text.slice(bar + 1, ends[i + 1]);
    const lead = raw.trim() === '' ? Math.min(1, raw.length) : raw.length - raw.trimStart().length;
    return { from: line.from + bar + 1 + lead, to: line.from + bar + 1 + lead + raw.trim().length };
  });
}

function spansOfWords(text: string, name: { readonly startsWith: string; readonly endsWith: string }): Span[] {
  const [start, end] = [wordsPattern(name.startsWith), wordsPattern(name.endsWith)];
  if (start === null || end === null) {
    return [];
  }
  return blocksOf(text).flatMap((block) => {
    const inside = text.slice(block.from, block.to);
    const ends = [...inside.matchAll(end)];
    return [...inside.matchAll(start)].flatMap((first) =>
      ends
        .filter((last) => last.index >= first.index && last.index + last[0].length >= first.index + first[0].length)
        .map((last) => ({ from: block.from + first.index, to: block.from + last.index + last[0].length })),
    );
  });
}

/** The words with any spacing between them, a line break included. */
function wordsPattern(words: string): RegExp | null {
  const parts = words.trim().split(/\s+/).filter((word) => word !== '');
  return parts.length === 0 ? null : new RegExp(parts.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'g');
}

const plain = (text: string): string => text.replace(/[*_`~]/g, '').replace(/\s+/g, ' ').trim();

/** The cells in the named column of the rows whose first cell, or else any one cell, is the named one. */
function spansOfCell(text: string, name: { readonly row: string; readonly column: string }): Span[] {
  const cells = (line: Span & { readonly text: string }): { span: Span; text: string }[] => cellsOf(line).map((span) => ({ span, text: plain(text.slice(span.from, span.to)) }));
  const byFirst: Span[] = [];
  const byAny: Span[] = [];
  const lines = linesOf(text);
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!ROW.test(lines[i]!.text) || !RULE_ROW.test(lines[i + 1]!.text)) {
      continue;
    }
    const columns = cells(lines[i]!).flatMap((cell, at) => (cell.text === plain(name.column) ? [at] : []));
    for (i += 2; i < lines.length && ROW.test(lines[i]!.text); i++) {
      const row = cells(lines[i]!);
      const hits = columns.flatMap((at) => (row[at] === undefined ? [] : [row[at].span]));
      byFirst.push(...(row[0]?.text === plain(name.row) ? hits : []));
      byAny.push(...(row.some((cell) => cell.text === plain(name.row)) ? hits : []));
    }
  }
  return byFirst.length > 0 ? byFirst : byAny;
}

function lineAround(text: string, span: Span): Span {
  const end = text.indexOf('\n', span.to);
  return { from: text.lastIndexOf('\n', span.from - 1) + 1, to: end < 0 ? text.length : end };
}

/** A cell holds one line, and a bar in it is written `\|`. */
function asCell(text: string): string {
  return text.trim().replace(/\\?\|/g, '\\|').replace(/\s*\n\s*/g, '<br>');
}

function called(name: PassageName): string {
  return name.kind === 'words' ? `a passage from "${name.startsWith}" to "${name.endsWith}"` : `a cell in row "${name.row}", column "${name.column}"`;
}

function missing(given: string, name: PassageName): string {
  if (name.kind === 'cell') {
    const headers = linesOf(given).flatMap((line, i, all) => (ROW.test(line.text) && RULE_ROW.test(all[i + 1]?.text ?? '') ? [line.text.trim()] : []));
    return `there is ${called(name)} nowhere in the text you were given. ${headers.length === 0 ? 'It has no table.' : `Its tables have the columns ${headers.join(' and ')}; name the row by the text of its first cell.`}`;
  }
  return `there is ${called(name)} nowhere in the text you were given. Both must stand in one paragraph or one table cell, word for word.`;
}

function several(given: string, name: PassageName, found: readonly Span[]): string {
  const lines = [...new Set(found.map((span) => given.slice(0, span.from).split('\n').length))].join(', ');
  return `${called(name)} fits ${found.length} passages (line ${lines}). ${name.kind === 'words' ? 'Give more of the first and last words.' : 'Name the row by a cell that only this row has, or use old_text.'}`;
}

/** What stands under that name now, for a model whose text is older. */
function presentPassage(now: string, name: PassageName): string {
  const found = name.kind === 'words' ? spansOfWords(now, name) : spansOfCell(now, name);
  const span = found[0];
  return found.length === 1 && span !== undefined ? `It reads now: ${JSON.stringify(now.slice(span.from, span.to))}` : 'It is not there any more; read the file again.';
}
