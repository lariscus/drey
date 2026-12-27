import { overlapping } from '../../../shared/change-blocks';
import { rangeOf, type ChangePlace, type SeenPlace } from '../../../shared/review';
import { confirmedPlaces, placeEdits, type PlaceEdit, type ThreadPlace } from './change-fit';

/** One place of an open change, decided on its own. */
export interface PartOfChange {
  readonly place: ChangePlace;
  readonly seen: SeenPlace;
  /** What accepting it writes; `null`: its text reads differently now. */
  readonly edit: PlaceEdit | null;
  /** Where it stands, or stood last. */
  readonly heldAt: number;
}

/** The edit one place makes to `buffer`; `null` when its text does not stand there. */
export function editOfPlace(place: ChangePlace, buffer: string, held?: ThreadPlace): PlaceEdit | null {
  const at = confirmedPlaces([place], buffer, [held]);
  return at === null ? null : placeEdits([place], at)[0]!;
}

/** The places of a change that does not fit `buffer` as a whole, each looked for by itself; no two take the same words. */
export function partsApart(places: readonly ChangePlace[], seen: readonly SeenPlace[], held: readonly ThreadPlace[] | undefined, buffer: string): readonly PartOfChange[] {
  const taken: PlaceEdit[] = [];
  return places.map((place, i) => {
    const edit = editOfPlace(place, buffer, held?.[i]);
    const free = edit !== null && !taken.some((one) => overlapping(one, edit) || (one.from === edit.from && one.to === edit.to));
    if (free) {
      taken.push(edit);
    }
    return { place, seen: seen[i]!, edit: free ? edit : null, heldAt: held?.[i]?.from ?? rangeOf(buffer, place)?.from ?? 0 };
  });
}
