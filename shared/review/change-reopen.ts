/**
 * D-283: whether a settled change may be opened again. Reopened, it stands as an open change on its passage; that
 * passage must not carry another open change, or two changes would act on the same words. The open change there is
 * either the call's own later change (the one that superseded it, or a new one of the same author) or another
 * author's; either way the owner settles that one first. Pure.
 */
import { sameAuthor } from './companion-author';
import { MrsfSidecar } from './mrsf-sidecar';
import { isSuggestion, placesOf, type MrsfComment } from './mrsf-types';
import { actsOn, heldFor, locatePlaces } from './place-fit';
import type { EditorPlaces } from './change-store';

/** Why a reopen is refused: `own`, a later open change of the same author; `other`, another author's open change. */
export interface ReopenBlock {
  readonly reason: 'own' | 'other';
  /** The open change in the way. */
  readonly by: MrsfComment;
}

const overlaps = (a: readonly [number, number], b: readonly [number, number]): boolean => a[0] <= b[1] && b[0] <= a[1];

/** The spans a change acts on in `base` (`held`: where the editor holds its places), or none when it cannot be placed. */
function spansIn(comment: MrsfComment, base: string, held?: EditorPlaces): (readonly [number, number])[] {
  const places = placesOf(comment);
  const at = locatePlaces(places, base, heldFor(places, held?.get(comment.id)));
  return at === null ? [] : at.map((span, i) => actsOn({ ...span, insertAfter: places[i]!.insertAfter }));
}

/**
 * The open change that keeps the settled change `id` from being reopened in `base`, or `null` when nothing does (a
 * comment, an unknown id, a change that cannot be placed and so meets nothing). `editor`: where the tab holds the
 * open changes (D-279).
 */
export function reopenBlock(sidecar: MrsfSidecar, id: string, base: string, editor?: EditorPlaces): ReopenBlock | null {
  const target = sidecar.find(id);
  if (target === undefined || !isSuggestion(target)) {
    return null;
  }
  const mine = spansIn(target, base);
  if (mine.length === 0) {
    return null;
  }
  for (const other of sidecar.comments()) {
    if (other.id === id || !isSuggestion(other) || other.resolved) {
      continue;
    }
    if (spansIn(other, base, editor).some((theirs) => mine.some((span) => overlaps(span, theirs)))) {
      return { reason: sameAuthor(other.author, target.author) ? 'own' : 'other', by: other };
    }
  }
  return null;
}
