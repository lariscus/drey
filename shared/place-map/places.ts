/** The text of a `map` block: a line for each place, `name | latitude, longitude | group`, the group optional. */

/** The language of the fence. */
export const MAP_FENCE = 'map';

export interface Place {
  /** Counted over the whole block, as it stands on the map and in the list. */
  readonly number: number;
  readonly name: string;
  readonly lat: number;
  readonly lon: number;
}

/** The places of one group in the order they are written; `name` is null for those without one. */
export interface PlaceGroup {
  readonly name: string | null;
  /** Which colour it takes, from 0. */
  readonly colour: number;
  readonly places: readonly Place[];
}

/** A line that names no place on the map. `line` counts from 1 inside the block. */
export interface WrongLine {
  readonly line: number;
  readonly text: string;
}

export interface PlaceList {
  readonly groups: readonly PlaceGroup[];
  readonly wrong: readonly WrongLine[];
}

/** How many colours there are (`--map-group-1` and on): a week and one more. After them they begin again. */
export const GROUP_COLOURS = 8;

const NUMBER = String.raw`[+-]?\d{1,3}(?:\.\d+)?`;
const POSITION = new RegExp(String.raw`^(${NUMBER})\s*,\s*(${NUMBER})$`);

function placeOf(line: string, number: number): { readonly place: Place; readonly group: string | null } | null {
  const [name = '', position = '', group = '', ...more] = line.split('|').map((part) => part.trim());
  const found = POSITION.exec(position);
  if (name === '' || found === null || more.length > 0) {
    return null;
  }
  const [lat, lon] = [Number(found[1]), Number(found[2])];
  return Math.abs(lat) > 90 || Math.abs(lon) > 180 ? null : { place: { number, name, lat, lon }, group: group === '' ? null : group };
}

export function readPlaces(source: string): PlaceList {
  const groups = new Map<string | null, Place[]>();
  const wrong: WrongLine[] = [];
  let number = 1;
  source.split(/\r?\n/).forEach((text, at) => {
    if (text.trim() === '') {
      return;
    }
    const read = placeOf(text, number);
    if (read === null) {
      wrong.push({ line: at + 1, text: text.trim() });
      return;
    }
    number += 1;
    groups.set(read.group, [...(groups.get(read.group) ?? []), read.place]);
  });
  return { groups: [...groups].map(([name, places], at) => ({ name, colour: at % GROUP_COLOURS, places })), wrong };
}

export const placesOf = (list: PlaceList): readonly Place[] => list.groups.flatMap(({ places }) => places);

/** The place in Google Maps, which on a phone opens its app. */
export const placeAddress = ({ lat, lon }: Pick<Place, 'lat' | 'lon'>): string => `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
