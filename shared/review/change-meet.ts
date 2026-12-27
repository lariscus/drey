/**
 * Which open changes a new call's places meet (D-280, D-286): the decision half of `writeChange`, pure and without
 * the sidecar. An open change is placed by the shared fit rule (`place-fit.ts`), from where the editor holds it when the
 * caller knows (D-279): a change that cannot be placed meets no call of another author, so a dead one-word place
 * elsewhere never refuses one.
 *
 * A change is always one call's text and one call's reason (D-286), so a met change is never rewritten:
 * - an open change of the **call's author** it meets is superseded whole, its places the call did not touch with it;
 *   one that cannot be placed is met where it was last (D-285);
 * - an open change of **another author** it meets refuses the call: nothing is written, the owner is asked first.
 * Every place of the call goes into its own new change.
 */
import { sameChange, type TextEdit } from '../change-blocks';
import { sameAuthor } from './companion-author';
import type { ChangePlace, MrsfComment } from './mrsf-types';
import { actsOn, type Span } from './place-fit';
import type { ProposedChange } from './suggestions';

/** A place as the store compares and writes it: where, and the new text. */
export type Place = Pick<ProposedChange, 'from' | 'to' | 'proposed' | 'insertAfter'>;

/** An open change of the sidecar, with where each of its places stands in the note — none where it cannot be placed. */
export interface Standing {
  readonly comment: MrsfComment;
  readonly places: readonly ChangePlace[];
  /** Where every place stands, by the fit rule; `null` when the change cannot be placed. */
  readonly at: readonly Span[] | null;
  /**
   * D-285: for a change that cannot be placed, where each place was last: where the editor last held it, else its
   * recorded line and columns. Only a call of the change's own author meets it there, and only to supersede it.
   */
  readonly near?: readonly (Span | undefined)[];
}

/** The place a standing change's `i`-th place is, with its text — `undefined` where the change cannot be placed. */
export function atPlace(standing: Standing, i: number): Place | undefined {
  const at = standing.at?.[i];
  const place = standing.places[i];
  return at === undefined || place === undefined ? undefined : { from: at.from, to: at.to, proposed: place.proposed, insertAfter: place.insertAfter };
}

/** Whether two acting spans meet (an end that touches counts). */
export const overlaps = (a: readonly [number, number], b: readonly [number, number]): boolean => a[0] <= b[1] && b[0] <= a[1];

/** An open change the call meets, and which of its places the call's places act on. */
export interface Met {
  readonly standing: Standing;
  readonly touched: ReadonlySet<number>;
}

/** What the call's places meet, in file order: open changes of the call's author, and of anyone else. */
export interface Meeting {
  /** Superseded whole by the call. */
  readonly mine: readonly Met[];
  /** Another author's: the call is refused. */
  readonly others: readonly Met[];
}

/** Where a detached change's `i`-th place was last (D-285), as a place; `undefined` when nothing says. */
function nearPlace(standing: Standing, i: number): Place | undefined {
  const near = standing.near?.[i];
  const place = standing.places[i];
  return near === undefined || place === undefined ? undefined : { from: near.from, to: near.to, proposed: place.proposed, insertAfter: place.insertAfter };
}

const editOf = (place: Place): TextEdit => {
  const [from, to] = actsOn(place);
  return { from, to, insert: place.proposed };
};

/** Two insertions of one text with nothing but blank lines between their points. */
function bringsTheSame(base: string | undefined, a: Place, b: Place): boolean {
  const [one, other] = [editOf(a), editOf(b)];
  return base !== undefined && one.from === one.to && other.from === other.to && one.insert.trim() === other.insert.trim() && sameChange(base, [one], [other]);
}

/**
 * The open changes among `open` that the call's `fresh` places meet, split by `author` (the rules above). A change of
 * the call's author that cannot be placed is met where it was last (D-285: asking again replaces it); another
 * author's only where it stands. In the text `base` a call also meets a change that puts in the same text at the same
 * place, though blank lines lie between the two points: accepting both would put it there twice.
 */
export function meetChanges(open: readonly Standing[], fresh: readonly Place[], author: string, base?: string): Meeting {
  const spans = fresh.map((place) => actsOn(place));
  const met = open.flatMap((standing): Met[] => {
    const own = sameAuthor(standing.comment.author, author);
    const touched = new Set(
      standing.places.flatMap((_, i) => {
        const theirs = atPlace(standing, i) ?? (own ? nearPlace(standing, i) : undefined);
        return theirs !== undefined && fresh.some((place, at) => overlaps(spans[at]!, actsOn(theirs)) || bringsTheSame(base, place, theirs)) ? [i] : [];
      }),
    );
    return touched.size === 0 ? [] : [{ standing, touched }];
  });
  return {
    mine: met.filter((entry) => sameAuthor(entry.standing.comment.author, author)),
    others: met.filter((entry) => !sameAuthor(entry.standing.comment.author, author)),
  };
}
