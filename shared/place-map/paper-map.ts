/** A `map` block on paper: the map as it stood on screen, where it was shown there, and the list of its places. */
import { CREDIT, CREDIT_ADDRESS, pointOn, tilesOn, ZOOM_MOST, type MapSize, type MapView } from './tiles';
import { placeAddress, readPlaces, type PlaceGroup } from './places';

/** One map as it stands on screen; `source` is the text of its block. */
export interface ShownMap extends MapView, MapSize {
  readonly source: string;
}

/** The text column of the page, in points of the screen. */
const PAPER_WIDTH = 620;

const isShown = (map: ShownMap): boolean =>
  [map.lat, map.lon, map.width, map.height].every(Number.isFinite) && Number.isInteger(map.zoom) && map.zoom >= 0 && map.zoom <= ZOOM_MOST && map.width > 0 && map.height > 0 && map.height <= 1_000;

export function paperMap(source: string, maps: readonly ShownMap[], escape: (text: string) => string): string {
  const { groups, wrong } = readPlaces(source);
  const map = maps.find((one) => one.source.trim() === source.trim() && isShown(one));
  const lines = wrong.map(({ line, text }) => `<p class="map-wrong">Line ${line} is no place: ${escape(text)}</p>`);
  return `<div class="map-block">${map === undefined ? '' : drawn(map, groups)}${groups.map((group) => listed(group, escape)).join('')}${lines.join('')}</div>\n`;
}

function drawn(map: ShownMap, groups: readonly PlaceGroup[]): string {
  const size = { width: Math.min(PAPER_WIDTH, map.width), height: map.height };
  const at = (left: number, top: number): string => `left:${left.toFixed(1)}px;top:${top.toFixed(1)}px`;
  const tiles = tilesOn(map, size).map(({ address, left, top }) => `<img src="${address}" alt="" style="${at(left, top)}">`);
  const marks = groups.flatMap(({ colour, places }) =>
    places.map((place) => {
      const { x, y } = pointOn(map, size, place);
      return `<span class="map-number map-colour-${colour + 1}" style="${at(x, y)}">${place.number}</span>`;
    }),
  );
  return `<div class="map-paper" style="width:${size.width}px;height:${size.height}px">${tiles.join('')}${marks.join('')}<a class="map-credit" href="${CREDIT_ADDRESS}">${CREDIT}</a></div>`;
}

function listed({ name, colour, places }: PlaceGroup, escape: (text: string) => string): string {
  const rows = places.map((place) => `<div><span class="map-number map-colour-${colour + 1}">${place.number}</span> <a href="${escape(placeAddress(place))}">${escape(place.name)}</a></div>`);
  return `<div class="map-group">${name === null ? '' : `<strong>${escape(name)}</strong>`}${rows.join('')}</div>`;
}
