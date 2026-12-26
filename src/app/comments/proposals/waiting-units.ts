import { proposedUnits, sameChange, standsAlready, type ChangedPlace, type ProposedUnit, type TextEdit } from '../../../../shared/change-blocks';
import { isSuggestion, placesOf, placeWords, wordingsOf, type ChangePlace } from '../../../../shared/review';
import type { ReviewDoc } from '../review-doc';
import { drawnInText, type PlacedThread } from '../review-threads';

/**
 * What waits for his word in one note, cut into what is decided with one click: a change of a comment file can hold
 * places that have nothing to do with each other, and each of them is a proposal of its own. Pure but for where the
 * note's comments keep the places.
 */

export interface WaitingUnit {
  /** Of its contents, so it names the same proposal after the comment file was read again, and no other. */
  readonly id: string;
  readonly commentId: string;
  /** What its places say (`placeWords`), to find them in the comment as it stands when he has decided. */
  readonly words: readonly string[];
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
  readonly answers: readonly { readonly label: string; readonly text: string; readonly edit: TextEdit | null }[];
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
  const seen = new Map<string, number>();
  const cut = threads.filter(({ root }) => isSuggestion(root)).map((thread) => partsOf(review, thread, text));
  const parted = unitsApart(text, cut.map(({ placed }) => placed.map(({ edit }) => edit)));
  const units = cut.flatMap((parts, index) => unitsOf(parts, parted[index]!, text));
  const named = units.map((unit) => {
    const id = `${unit.commentId}:${hash(unit.words.join('\n'))}`;
    const count = seen.get(id) ?? 0;
    seen.set(id, count + 1);
    return { ...unit, id: count === 0 ? id : `${id}:${count}` };
  });
  const questions = threads.filter((thread) => !isSuggestion(thread.root) && drawnInText(thread)).map((thread) => questionOf(review, thread, text));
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
  const words = placesOf(root).map(placeWords);
  const common = { commentId: root.id, reason: root.text, inText: drawnInText(thread) };
  const fitting = units.map(({ edits, places }): Omit<WaitingUnit, 'id'> => {
    const own = edits.map((at) => placed[at]!);
    const made = own.map(({ edit }) => edit);
    return { ...common, words: own.map(({ index }) => words[index]!), edits: made, places, state: standsAlready(text, made) ? 'stands' : 'open' };
  });
  const moved = parts.flatMap((part, index): Omit<WaitingUnit, 'id'>[] =>
    part.edit !== null
      ? []
      : [{ ...common, words: [words[index]!], edits: [], places: [proposedAt(Math.min(part.heldAt, text.length), part.place.proposed)], state: standsIn(text, part.place) ? 'stands' : 'moved' }],
  );
  return [...fitting, ...moved];
}

/** What was proposed is in the note word for word: between the words it was meant for, or as a sentence anywhere. */
function standsIn(text: string, { proposed, insertAfter, selected_text: old, before, after }: ChangePlace): boolean {
  const words = proposed.trim();
  const between = before !== undefined && after !== undefined && before.trim() + after.trim() !== '';
  return words !== '' && ((/\s/.test(words) && text.includes(words)) || (between && text.includes(`${before}${insertAfter ? (old ?? '') : ''}${proposed}${after}`)));
}

/** The proposed text where the place was last seen. */
function proposedAt(at: number, proposed: string): ChangedPlace {
  const span = { from: at, to: at };
  return { id: 'moved', kind: 'block', change: 'removed', ...span, before: proposed, block: 'paragraph', quiet: false, shown: span, old: proposed.trim(), oldFrom: 0, pieces: null, table: null, undo: [] };
}

function questionOf(review: ReviewDoc, { root, place }: PlacedThread, text: string): WaitingQuestion {
  const [from, to] = [place.from ?? 0, place.to ?? 0];
  const answers = wordingsOf(root).map(({ label, place: wording }) => {
    const edit = review.editOf(wording, text);
    const inRow = edit !== null && text.slice(text.lastIndexOf('\n', edit.from - 1) + 1).trimStart().startsWith('|');
    return { label, text: asRead(wording.proposed, inRow), edit };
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
    } else if (!taken.some(({ edits }) => edits.some((one) => unit.edits.some((other) => meet(one, other))))) {
      taken.push(unit);
      settled.push(unit);
    }
  }
  const twins = units.filter((unit) => !wanted.has(unit.id) && same(unit));
  return { edits: taken.flatMap(({ edits }) => edits).sort(inOrder), settled: [...settled, ...twins], stood, twins: twins.length };
}

const meet = (a: TextEdit, b: TextEdit): boolean => a.from < b.to && b.from < a.to;
