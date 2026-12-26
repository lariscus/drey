/**
 * A change in several places, decided place by place: what is settled leaves the change as a record of its own, and
 * the rest goes on waiting as it was recorded. Pure.
 */
import type { MrsfSidecar } from './mrsf-sidecar';
import { placesOf, type ChangePlace, type MrsfComment, type MrsfPlace, type SuggestionOutcome } from './mrsf-types';
import { newCommentId } from './sidecar-path';

/** A change's places as recorded: the comment's own anchor first, then `x_drey_places`. */
function recordsOf(comment: MrsfComment): MrsfPlace[] {
  const { selected_text, anchored_text, line, end_line, start_column, end_column, x_drey_insert, x_drey_before, x_drey_after } = comment;
  const fields = { selected_text, anchored_text, line, end_line, start_column, end_column, x_drey_insert, x_drey_before, x_drey_after };
  const first = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
  return [{ ...first, x_drey_proposed: comment.x_drey_proposed ?? '' }, ...(comment.x_drey_places ?? [])];
}

/**
 * Keeps the places `keep` (indices, in order) of the suggestion `comment` (req-830, R4: what an ask's change keeps),
 * **as they are recorded**: the first is the comment itself, every one after it an entry of `x_drey_places`. A kept
 * place is never recorded anew (D-281): its words, line fields and context stay, so the editor's carried position
 * still belongs to it after the reload. The id, the author, the thread, the reason and the timestamp stay.
 */
export function keepPlaces(sidecar: MrsfSidecar, comment: MrsfComment, keep: readonly number[]): void {
  const records = recordsOf(comment);
  const [first, ...rest] = keep.map((i) => records[i]!);
  if (first === undefined) {
    sidecar.remove(comment.id);
    return;
  }
  sidecar.update(comment.id, {
    selected_text: first.selected_text ?? null,
    anchored_text: first.anchored_text ?? null,
    line: first.line ?? null,
    end_line: first.end_line ?? null,
    start_column: first.start_column ?? null,
    end_column: first.end_column ?? null,
    x_drey_proposed: first.x_drey_proposed,
    x_drey_insert: first.x_drey_insert ?? null,
    x_drey_before: first.x_drey_before ?? null,
    x_drey_after: first.x_drey_after ?? null,
    x_drey_places: rest.length > 0 ? rest : null,
  });
}

/** One place of a change as it was seen, to find it in the comment as it stands by now. */
export interface SeenPlace {
  /** Which of the places it is, whatever others read the same. */
  readonly name: string;
  /** What it says, whatever line it is recorded at. */
  readonly words: string;
  /** No other place of the change said the same when it was seen. */
  readonly alone: boolean;
}

const wordsOf = (place: ChangePlace): string => JSON.stringify([place.selected_text ?? '', place.proposed, place.insertAfter]);

/** The places of a change, called `names`. */
export function seenPlaces(places: readonly ChangePlace[], names: readonly string[]): readonly SeenPlace[] {
  const words = places.map(wordsOf);
  return words.map((one, i) => ({ name: names[i]!, words: one, alone: words.indexOf(one) === words.lastIndexOf(one) }));
}

/**
 * Where the places `seen` stand among those the change has `now`; `null`: one of them is not there any more. A place
 * is known by its name. Its words alone find it only while no other said the same, then or now: among several, the
 * wrong one would be decided.
 */
export function placesSeen(now: readonly SeenPlace[], seen: readonly SeenPlace[]): readonly number[] | null {
  const found = seen.map((one) => {
    const at = now.findIndex(({ name }) => name === one.name);
    return at >= 0 || !one.alone ? at : now.findIndex(({ words, alone }) => alone && words === one.words);
  });
  return found.includes(-1) || new Set(found).size < found.length ? null : found.sort((a, b) => a - b);
}

/**
 * Settles the places `decided` (indices) of the open change `id`. All of them: the change itself is settled. Some: they
 * become a settled change of the same author, reason and time, so what he decided stays readable, and `id` keeps the
 * others with its replies.
 */
export function settlePlaces(sidecar: MrsfSidecar, id: string, decided: readonly number[], outcome: SuggestionOutcome): void {
  const comment = sidecar.find(id);
  if (comment === undefined || decided.length === 0) {
    return;
  }
  const records = recordsOf(comment);
  const rest = records.flatMap((_, i) => (decided.includes(i) ? [] : [i]));
  if (rest.length === 0) {
    sidecar.update(id, { resolved: true, x_drey_outcome: outcome });
    return;
  }
  const [first, ...more] = decided.map((i) => records[i]!);
  keepPlaces(sidecar, comment, rest);
  const { author, timestamp, text, type } = comment;
  sidecar.add({ id: newCommentId(), author, timestamp, text, ...(type === undefined ? {} : { type }), resolved: true, ...first!, ...(more.length > 0 ? { x_drey_places: more } : {}), x_drey_outcome: outcome });
}
