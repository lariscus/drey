import { placesBetween } from './places';

/**
 * `now` with the place `id` as it was in `before`, everything else as it is; `null` when the two texts have no such
 * place (any more). Taking back every place, in any order and the quiet ones last, gives `before`.
 */
export function withoutPlace(before: string, now: string, id: string): string | null {
  const place = placesBetween(before, now).find((one) => one.id === id);
  if (place === undefined) {
    return null;
  }
  let out = '';
  let at = 0;
  for (const edit of place.undo) {
    out += now.slice(at, edit.from) + edit.insert;
    at = edit.to;
  }
  return out + now.slice(at);
}
