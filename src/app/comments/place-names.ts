import { placeKey, type ChangePlace } from '../../../shared/review';

/**
 * What each place of an open change is called while its note is open. A place is known by all that is recorded of it
 * ({@link placeKey}), so the same words on two lines are two places; and it keeps its name when a save brings its
 * recorded line and context up to date, so a button drawn before that still means the same place.
 */
export class PlaceNames {
  /** By comment: the key a place has now, and its name. */
  private readonly renewed = new Map<string, ReadonlyMap<string, string>>();

  of(id: string, places: readonly ChangePlace[]): readonly string[] {
    const known = this.renewed.get(id);
    const seen = new Map<string, number>();
    return places.map((place) => {
      const key = placeKey(place);
      const name = known?.get(key) ?? key;
      const count = seen.get(name) ?? 0;
      seen.set(name, count + 1);
      return count === 0 ? name : `${name}#${count}`;
    });
  }

  /** The places of `id` were recorded anew, each where it stands now. */
  renew(id: string, before: readonly ChangePlace[], now: readonly ChangePlace[]): void {
    const names = this.of(id, before);
    this.renewed.set(id, new Map(now.map((place, i) => [placeKey(place), names[i]!])));
  }
}
