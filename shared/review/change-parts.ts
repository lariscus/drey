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

/** What a place says, whatever line it is recorded at: its words and what they become. */
export const placeWords = (place: ChangePlace): string => JSON.stringify([place.selected_text ?? '', place.proposed, place.insertAfter]);

/** Which places of `comment` say `words`, each place for one of them; `null`: one of them is not there any more. */
export function placesSaying(comment: MrsfComment, words: readonly string[]): readonly number[] | null {
  const left = placesOf(comment).map((place): string | null => placeWords(place));
  const found = words.map((one) => {
    const at = left.indexOf(one);
    if (at >= 0) {
      left[at] = null;
    }
    return at;
  });
  return found.includes(-1) ? null : found.sort((a, b) => a - b);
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
