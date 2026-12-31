/**
 * One task line: a list item with a box, or any other line with `#task`. Its marks are those of the Tasks plugin for
 * Obsidian, and that of a reminder is its Reminder plugin's, so both programs read and write the same notes. The words
 * `due:` and `done:` come from imported meeting notes: they are read and taken off, never written.
 */
import { formatDate } from '../../../shared/timestamp.js';

export type TaskPriority = 'highest' | 'high' | 'low';

/** A due date, a reminder (`YYYY-MM-DD HH:MM`) or a priority on a task. */
export type Mark =
  | { readonly kind: 'due'; readonly due: string }
  | { readonly kind: 'remind'; readonly remind: string }
  | { readonly kind: 'priority'; readonly priority: TaskPriority };
/** The mark a task gets, or null to take it off. */
export type MarkChange =
  | { readonly kind: 'due'; readonly due: string | null }
  | { readonly kind: 'remind'; readonly remind: string | null }
  | { readonly kind: 'priority'; readonly priority: TaskPriority | null };
export type TaskChange = MarkChange | { readonly kind: 'done'; readonly done: boolean };

const GLYPHS: Readonly<Record<TaskPriority, string>> = { highest: '🔺', high: '⏫', low: '🔽' };
export const PRIORITIES = Object.keys(GLYPHS) as TaskPriority[];

/** A list item's marker as Markdown (GFM) takes it: a bullet or a number. */
export const LIST_MARKER = String.raw`(?:[-*+]|\d{1,9}[.)])`;
/** 1 = up to and with the `[`, 2 = what is in the box, 3 = the rest. */
const CHECKBOX = new RegExp(String.raw`^([ \t]*${LIST_MARKER}[ \t]+\[)([ xX])(\].*)$`);
const BULLET = new RegExp(String.raw`^[ \t]*${LIST_MARKER}[ \t]+`);
const TASK_TAG = /(^|\s)#task(?:\/[\p{L}\p{N}_-]+)*(?=\s|$)/u;
const TASK_TAGS = new RegExp(TASK_TAG, 'gu');
const DONE_TAG = /(^|\s)#task\/done(?=\s|$)/u;
const LAST_BLANKS = /[ \t]+$/;

/** One form of a mark. `off` matches it with the gap behind it, so taking it off leaves no double one. */
interface MarkForm {
  readonly on: RegExp;
  readonly off: RegExp;
}

const markForm = (source: string): MarkForm => ({
  on: new RegExp(String.raw`(^|\s)${source}(?=\s|$)`, 'u'),
  off: new RegExp(String.raw`(^|\s)${source}(?:[ \t]+(?=\S)|[ \t]*$)`, 'gu'),
});

const DAY = String.raw`(\d{4}-\d{2}-\d{2})`;
const DUE = markForm(String.raw`📅[ \t]+${DAY}`);
const DUE_WORD = markForm(String.raw`due:[ \t]*${DAY}`);
const REMIND = markForm(String.raw`⏰\uFE0F?[ \t]+(\d{4}-\d{2}-\d{2}[ \t]+(?:[01]?\d|2[0-3]):[0-5]\d)`);
/** Other programs may write the sign with a variation selector. */
const COMPLETED = markForm(String.raw`✅\uFE0F?[ \t]+${DAY}`);
const DONE_WORD = markForm(String.raw`done:[ \t]*${DAY}`);
const PRIORITY = markForm(`([${Object.values(GLYPHS).join('')}])`);

const valueOf = (line: string, form: MarkForm): string | null => form.on.exec(line)?.[2] ?? null;
/** `2026-10-14 9:00` with the hour in two digits, so that reminders sort as text. */
function momentIn(value: string): string {
  const [day, time] = value.split(/[ \t]+/) as [string, string];
  return `${day} ${time.padStart(5, '0')}`;
}

const levelOf = (glyph: string | null): TaskPriority | null =>
  PRIORITIES.find((level) => GLYPHS[level] === glyph) ?? null;
/** One form after the other: of two marks side by side, the second lends its gap to the first. */
const takeOff = (line: string, forms: readonly MarkForm[]): string =>
  forms.reduce((rest, { off }) => rest.replace(off, '$1'), line);

export const isTaskLine = (line: string): boolean => CHECKBOX.test(line) || TASK_TAG.test(line);

/**
 * What a line says of its task, or null when it is none. A box decides over `#task`, and a `done:` word over an open
 * box.
 */
export function readTaskLine(line: string) {
  const box = CHECKBOX.exec(line);
  if (box === null && !TASK_TAG.test(line)) {
    return null;
  }
  const words = (box === null ? line.replace(BULLET, '') : box[3]!.slice(1))
    .replace(TASK_TAGS, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  const doneWord = valueOf(words, DONE_WORD);
  const at = valueOf(words, REMIND);
  const remind = at === null ? null : momentIn(at);
  return {
    text: takeOff(words, [DUE, DUE_WORD, REMIND, DONE_WORD, COMPLETED, PRIORITY]).trim(),
    done: doneWord !== null || (box === null ? DONE_TAG.test(line) : box[2] !== ' '),
    kind: box === null ? ('tag' as const) : ('checkbox' as const),
    // A reminder says the day as well.
    due: valueOf(words, DUE) ?? valueOf(words, DUE_WORD) ?? remind?.slice(0, 10) ?? null,
    remind,
    priority: levelOf(valueOf(words, PRIORITY)),
    completed: valueOf(words, COMPLETED) ?? doneWord,
  };
}

/** Where a mark stands on its line; `to` is exclusive. */
export type PlacedMark = Mark & { readonly from: number; readonly to: number };

/** The due dates, reminders and priorities on a task line, left to right. */
export function marksOf(line: string): PlacedMark[] {
  if (!isTaskLine(line)) {
    return [];
  }
  const find = (form: MarkForm, mark: (value: string) => Mark): PlacedMark[] =>
    [...line.matchAll(new RegExp(form.on, 'gu'))].map((match) => ({
      ...mark(match[2]!),
      from: match.index + match[1]!.length,
      to: match.index + match[0].length,
    }));
  const due = (value: string): Mark => ({ kind: 'due', due: value });
  return [
    ...find(DUE, due),
    ...find(DUE_WORD, due),
    ...find(REMIND, (value) => ({ kind: 'remind', remind: momentIn(value) })),
    ...find(PRIORITY, (glyph) => ({ kind: 'priority', priority: levelOf(glyph)! })),
  ].sort((a, b) => a.from - b.from);
}

/** How a mark is written; null for none. */
export function markText(change: MarkChange): string | null {
  if (change.kind === 'due') {
    return change.due === null ? null : `📅 ${change.due}`;
  }
  if (change.kind === 'remind') {
    return change.remind === null ? null : `⏰ ${change.remind}`;
  }
  return change.priority === null ? null : GLYPHS[change.priority];
}

/** The line with `text` at its end in place of its marks of these forms; a line without them stays to the byte. */
function setMark(line: string, forms: readonly MarkForm[], text: string | null): string {
  if (text === null && forms.every(({ off }) => line.search(off) === -1)) {
    return line;
  }
  const rest = takeOff(line, forms).replace(LAST_BLANKS, '');
  return text === null ? rest : `${rest} ${text}`;
}

const dateDone = (line: string, done: boolean): string =>
  done ? setMark(line, [COMPLETED], `✅ ${formatDate(new Date())}`) : setMark(line, [DONE_WORD, COMPLETED], null);

/** The line after a change of its task. A task that is done already gets no date it did not earn today. */
export function changeTaskLine(line: string, change: TaskChange): string {
  if (!isTaskLine(line)) {
    return line;
  }
  if (change.kind === 'due') {
    return change.due === null || new RegExp(`^${DAY}$`).test(change.due)
      ? setMark(line, [DUE, DUE_WORD], markText(change))
      : line;
  }
  if (change.kind === 'remind') {
    return setMark(line, [REMIND], markText(change));
  }
  return change.kind === 'priority' ? setMark(line, [PRIORITY], markText(change)) : setDone(line, change.done);
}

function setDone(line: string, done: boolean): string {
  const box = CHECKBOX.exec(line);
  const ticked = box === null ? DONE_TAG.test(line) : box[2] !== ' ';
  const word = DONE_WORD.on.test(line);
  if (done ? ticked || (word && box === null) : !ticked && !word) {
    return line;
  }
  if (box !== null) {
    return dateDone(`${box[1]}${done ? 'x' : ' '}${box[3]}`, done);
  }
  const untagged = line.replace(DONE_TAG, '$1');
  // Where `#task/done` was all that made the line a task, `#task` takes its place.
  const kept = isTaskLine(untagged) ? untagged : line.replace(DONE_TAG, '$1#task');
  const bare = dateDone(kept.replace(LAST_BLANKS, ''), done);
  return done ? `${bare} #task/done` : bare;
}

/** The line with its completion date after its box, which the editor has just ticked or cleared. */
export function dateTickedLine(line: string): string {
  const box = CHECKBOX.exec(line);
  const done = box !== null && box[2] !== ' ';
  return box === null || (done && (COMPLETED.on.test(line) || DONE_WORD.on.test(line))) ? line : dateDone(line, done);
}
