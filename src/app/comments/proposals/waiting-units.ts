import { overlapping, proposedUnits, sameChange, standsAlready, type ChangedPlace, type ProposedUnit, type TextEdit } from '../../../../shared/change-blocks';
import { isSuggestion, wordingsOf, type ChangePlace, type SeenPlace } from '../../../../shared/review';
import { editOfPlace } from '../parts-of-change';
import type { ReviewDoc } from '../review-doc';
import { drawnInText, type PlacedThread } from '../review-threads';

/**
 * What waits for his word in one note, cut into what is decided with one click: a change of a comment file can hold
 * places that have nothing to do with each other, and each of them is a proposal of its own. Pure but for where the
 * note's comments keep the places.
 */

export interface WaitingUnit {
  /** Of its places, so it names the same proposal after the comment file was read again, and never another that reads the same. */
  readonly id: string;
  readonly commentId: string;
  /** Its places, to find them in the comment as it stands when he has decided. */
  readonly seen: readonly SeenPlace[];
  /** What Accept writes; none when it can not. */
  readonly edits: readonly TextEdit[];
  readonly places: readonly ChangedPlace[];
  readonly reason: string;
  /** `stands`: the note has the text already. `moved`: the text it belongs to reads differently now. */
  readonly state: 'open' | 'stands' | 'moved';
  /** Drawn in the text; one with a conversation keeps its card beside it. */
  readonly inText: boolean;
}

export interface WaitingQuestion {
  readonly id: string;
  readonly from: number;
  readonly to: number;
  readonly text: string;
  readonly answers: readonly WaitingAnswer[];
}

export interface WaitingAnswer {
  readonly label: string;
  /** What comes; empty: it only takes away. */
  readonly text: string;
  /** What goes, where the passage of the question does not show it; else null. */
  readonly old: string | null;
  readonly edit: TextEdit | null;
}

export interface Waiting {
  /** The text all offsets are in. */
  readonly now: string;
  readonly units: readonly WaitingUnit[];
  readonly questions: readonly WaitingQuestion[];
}

/** What waits in `text`, in its order. */
export function waitingIn(review: ReviewDoc, text: string): Waiting {
  const threads = review.threads().filter(({ root }) => !root.resolved);
  const cut = threads.filter(({ root }) => isSuggestion(root)).map((thread) => partsOf(review, thread, text));
  const parted = unitsApart(text, cut.map(({ placed }) => placed.map(({ edit }) => edit)));
  const units = cut.flatMap((parts, index) => unitsOf(parts, parted[index]!, text));
  const named = units.map((unit) => ({ ...unit, id: `${unit.commentId}:${hash(unit.seen.map(({ name }) => name).join('\n'))}` }));
  const questions = threads.filter((thread) => !isSuggestion(thread.root) && drawnInText(thread)).map((thread) => questionOf(thread, text));
  return { now: text, units: named.sort((a, b) => a.places[0]!.shown.from - b.places[0]!.shown.from), questions };
}

interface Parts {
  readonly thread: PlacedThread;
  readonly parts: ReturnType<ReviewDoc['partsOf']>;
  /** Those that fit, in the order of the text. */
  readonly placed: readonly { readonly index: number; readonly edit: TextEdit }[];
}

function partsOf(review: ReviewDoc, thread: PlacedThread, text: string): Parts {
  const parts = review.partsOf(thread.root.id, text);
  const placed = parts.flatMap((part, index) => (part.edit === null ? [] : [{ index, edit: part.edit }])).sort((a, b) => inOrder(a.edit, b.edit));
  return { thread, parts, placed };
}

/**
 * The units of each change. All that stand apart are compared with the note in one go, for that reads the whole note;
 * a change that meets another, or shows in one place with it, is compared alone.
 */
function unitsApart(text: string, changes: readonly (readonly TextEdit[])[]): readonly (readonly ProposedUnit[])[] {
  const apart = changes.map((edits, at) => edits.length > 0 && !changes.some((others, other) => other !== at && others.some((one) => edits.some((edit) => one.from <= edit.to && edit.from <= one.to))));
  const all = changes.flatMap((edits, change) => (apart[change] ? edits.map((edit, index) => ({ edit, change, index })) : [])).sort((a, b) => inOrder(a.edit, b.edit));
  const together = all.length === 0 ? [] : proposedUnits(text, all.map(({ edit }) => edit)).map((unit) => ({ ...unit, of: unit.edits.map((at) => all[at]!) }));
  return changes.map((edits, change) => {
    const own = together.filter(({ of }) => of.some((one) => one.change === change));
    if (own.length > 0 && own.every(({ of }) => of.every((one) => one.change === change))) {
      return own.map(({ of, places }) => ({ edits: of.map(({ index }) => index), places }));
    }
    return edits.length === 0 ? [] : proposedUnits(text, edits);
  });
}

const inOrder = (a: TextEdit, b: TextEdit): number => a.from - b.from || a.to - b.to;

function unitsOf({ thread, parts, placed }: Parts, units: readonly ProposedUnit[], text: string): Omit<WaitingUnit, 'id'>[] {
  const { root } = thread;
  const common = { commentId: root.id, reason: root.text, inText: drawnInText(thread) };
  const fitting = units.map(({ edits, places }): Omit<WaitingUnit, 'id'> => {
    const own = edits.map((at) => placed[at]!);
    const made = own.map(({ edit }) => edit);
    return { ...common, seen: own.map(({ index }) => parts[index]!.seen), edits: made, places, state: standsAlready(text, made) ? 'stands' : 'open' };
  });
  const moved = parts.flatMap((part): Omit<WaitingUnit, 'id'>[] =>
    part.edit !== null
      ? []
      : [{ ...common, seen: [part.seen], edits: [], places: [proposedAt(Math.min(part.heldAt, text.length), part.place.proposed)], state: standsIn(text, part.place, part.heldAt) ? 'stands' : 'moved' }],
  );
  return [...fitting, ...moved];
}

/**
 * What was proposed is in the note word for word: between the words it was meant for, or, where it is whole lines, as
 * lines beside where it was held last. The same words elsewhere say nothing about this place.
 */
function standsIn(text: string, place: ChangePlace, heldAt: number): boolean {
  const { proposed, insertAfter, before = '', after = '' } = place;
  if (proposed.trim() === '') {
    return false;
  }
  const wholeLines = proposed.trim().includes('\n') || (insertAfter && proposed.startsWith('\n')) || (before.endsWith('\n') && after.startsWith('\n'));
  return wholeLines ? linesBeside(text, proposed, heldAt) : betweenItsWords(text, place, heldAt);
}

/** Whether the words stand once in the line they were meant for: known by the words around them, or, without any, by where it was held. */
function betweenItsWords(text: string, { proposed, insertAfter, selected_text: old = '', before, after }: ChangePlace, heldAt: number): boolean {
  if (before === undefined || after === undefined) {
    return false;
  }
  const line = `${before}${insertAfter ? old : ''}${proposed}${after}`;
  const at = text.indexOf(line);
  // Without anything before or after them, they were the beginning or the end of their line.
  const begins = before !== '' || at === 0 || text[at - 1] === '\n';
  const ends = after !== '' || at + line.length === text.length || text[at + line.length] === '\n';
  return at >= 0 && begins && ends && text.indexOf(line, at + 1) === -1 && (/[\p{L}\p{N}]/u.test(before + after) || Math.abs(readableTo(text, at) - readableTo(text, heldAt)) <= 1);
}

const readable = (lines: string): string[] => lines.split('\n').map((line) => line.trimEnd()).filter((line) => line !== '');

/** Which line that is not blank `at` lies in, or comes before. */
const readableTo = (text: string, at: number): number => readable(text.slice(0, text.lastIndexOf('\n', at - 1) + 1)).length;

/** Whether the lines of `proposed` stand in `text` where `at` lies in them or next to them; blank lines do not count. */
function linesBeside(text: string, proposed: string, at: number): boolean {
  const [note, own, here] = [readable(text), readable(proposed), readableTo(text, at)];
  return note.some((_, i) => i <= here + 1 && i + own.length >= here && own.every((line, j) => note[i + j] === line));
}

/** The proposed text where the place was last seen. */
function proposedAt(at: number, proposed: string): ChangedPlace {
  const span = { from: at, to: at };
  return { id: 'moved', kind: 'block', change: 'removed', ...span, before: proposed, block: 'paragraph', quiet: false, shown: span, old: proposed.trim(), oldFrom: 0, pieces: null, table: null, undo: [] };
}

function questionOf({ root, place }: PlacedThread, text: string): WaitingQuestion {
  const [from, to] = [place.from ?? 0, place.to ?? 0];
  const answers = wordingsOf(root).map(({ label, place: wording }): WaitingAnswer => {
    const edit = editOfPlace(wording, text);
    const inRow = edit !== null && text.slice(text.lastIndexOf('\n', edit.from - 1) + 1).trimStart().startsWith('|');
    const [coming, going] = [asRead(wording.proposed, inRow), asRead(wording.selected_text ?? '', inRow)];
    const elsewhere = edit !== null && (edit.from < from || edit.to > to);
    return { label, text: coming, old: coming === '' || elsewhere ? going : null, edit };
  });
  return { id: root.id, from, to, text: root.text, answers };
}

/** A table row, or a part of one, without its pipes. */
function asRead(wording: string, inRow: boolean): string {
  const row = inRow ? wording : /^\s*\|(.*)\|\s*$/s.exec(wording)?.[1];
  return row === undefined ? wording.trim() : row.split(/(?<!\\)\|/).map((cell) => cell.trim()).filter((cell) => cell !== '').join(', ');
}

function hash(text: string): string {
  let value = 5381;
  for (let i = 0; i < text.length; i++) {
    value = (Math.imul(value, 33) ^ text.charCodeAt(i)) >>> 0;
  }
  return value.toString(36);
}

export interface AcceptPlan {
  /** In the order of the text. */
  readonly edits: readonly TextEdit[];
  /** What is decided by it, the ones that bring the same text among them. */
  readonly settled: readonly WaitingUnit[];
  /** Among the wanted, those whose text the note has already. */
  readonly stood: number;
  /** Of the others, those that bring nothing else than an accepted one: they went with it. */
  readonly twins: number;
}

/** What accepting `wanted` writes. The same text is put in once, however many of them bring it. */
export function acceptPlan({ now, units }: Waiting, wanted: ReadonlySet<string>): AcceptPlan {
  const taken: WaitingUnit[] = [];
  const same = (unit: WaitingUnit): boolean => unit.edits.length > 0 && taken.some(({ edits }) => sameChange(now, edits, unit.edits));
  const settled: WaitingUnit[] = [];
  let stood = 0;
  for (const unit of units.filter(({ id, state }) => wanted.has(id) && state !== 'moved')) {
    if (unit.state === 'stands') {
      stood++;
      settled.push(unit);
    } else if (same(unit)) {
      settled.push(unit);
    } else if (!taken.some(({ edits }) => edits.some((one) => unit.edits.some((other) => overlapping(one, other))))) {
      taken.push(unit);
      settled.push(unit);
    }
  }
  const twins = units.filter((unit) => !wanted.has(unit.id) && same(unit));
  return { edits: taken.flatMap(({ edits }) => edits).sort(inOrder), settled: [...settled, ...twins], stood, twins: twins.length };
}
