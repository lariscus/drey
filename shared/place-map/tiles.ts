/** Where a place and a picture of the map stand: Web Mercator, in the numbering of the tiles of OpenStreetMap. */

export const TILE_HOST = 'tile.openstreetmap.org';
export const CREDIT = '© OpenStreetMap contributors';
export const CREDIT_ADDRESS = 'https://www.openstreetmap.org/copyright';

const TILE = 256;
const ZOOM_LEAST = 2;
/** The closest one there are pictures for. */
export const ZOOM_MOST = 19;
/** The closest the first look goes: one place alone still shows the streets around it. */
const ZOOM_FIRST_MOST = 16;
/** Free space around the outermost places, so that their marks stand whole. */
const EDGE = 32;
/** Where the square world of this projection ends. */
const LAT_MOST = 85.0511;

export interface Position {
  readonly lat: number;
  readonly lon: number;
}

/** What stands in the middle, and how close. */
export interface MapView extends Position {
  readonly zoom: number;
}

export interface MapSize {
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** One picture; `left` and `top` from the corner of the map. */
export interface Tile {
  readonly address: string;
  readonly left: number;
  readonly top: number;
}

const worldSize = (zoom: number): number => TILE * 2 ** zoom;
const within = (value: number, least: number, most: number): number => Math.min(most, Math.max(least, value));

export function project({ lat, lon }: Position, zoom: number): Point {
  const sine = Math.sin((within(lat, -LAT_MOST, LAT_MOST) * Math.PI) / 180);
  const size = worldSize(zoom);
  return { x: (lon / 360 + 0.5) * size, y: (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * size };
}

/** The longitude comes back between -180 and 180, however far the point lies to the side. */
export function unproject({ x, y }: Point, zoom: number): Position {
  const size = worldSize(zoom);
  const turn = x / size - Math.floor(x / size);
  return { lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * within(y, 0, size)) / size))) * 180) / Math.PI, lon: turn * 360 - 180 };
}

/** The longitudes in one run: places on both sides of the date line lie close together, not a world apart. */
function besideEachOther(places: readonly Position[]): readonly Position[] {
  const lons = places.map(({ lon }) => lon);
  return Math.max(...lons) - Math.min(...lons) <= 180 ? places : places.map(({ lat, lon }) => ({ lat, lon: lon < 0 ? lon + 360 : lon }));
}

/** The closest view that shows all places; there is at least one. */
export function viewOfAll(places: readonly Position[], { width, height }: MapSize): MapView {
  const run = besideEachOther(places);
  for (let zoom = ZOOM_FIRST_MOST; ; zoom -= 1) {
    const points = run.map((place) => project(place, zoom));
    const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    if (zoom === ZOOM_LEAST || (right - left <= width - 2 * EDGE && bottom - top <= height - 2 * EDGE)) {
      return { ...unproject({ x: (left + right) / 2, y: (top + bottom) / 2 }, zoom), zoom };
    }
  }
}

/** The view after the map was dragged by so many points. */
export function movedBy(view: MapView, dx: number, dy: number): MapView {
  const { x, y } = project(view, view.zoom);
  return { ...unproject({ x: x - dx, y: y - dy }, view.zoom), zoom: view.zoom };
}

/** One step closer or further; what stands under `at` (from the middle) stays there. */
export function zoomedBy(view: MapView, step: 1 | -1, at: Point = { x: 0, y: 0 }): MapView {
  const zoom = within(view.zoom + step, ZOOM_LEAST, ZOOM_MOST);
  const held = movedBy(view, -at.x, -at.y);
  return zoom === view.zoom ? view : movedBy({ ...held, zoom }, at.x, at.y);
}

export const canZoom = ({ zoom }: MapView, step: 1 | -1): boolean => (step === 1 ? zoom < ZOOM_MOST : zoom > ZOOM_LEAST);

/** Where a place stands on the map, from its corner. */
export function pointOn(view: MapView, { width, height }: MapSize, place: Position): Point {
  const size = worldSize(view.zoom);
  const [middle, point] = [project(view, view.zoom), project(place, view.zoom)];
  const aside = point.x - middle.x;
  return { x: width / 2 + aside - Math.round(aside / size) * size, y: height / 2 + point.y - middle.y };
}

/** The pictures the map shows now, and none beyond its edge. */
export function tilesOn(view: MapView, { width, height }: MapSize): readonly Tile[] {
  const across = 2 ** view.zoom;
  const middle = project(view, view.zoom);
  const [left, top] = [middle.x - width / 2, middle.y - height / 2];
  const tiles: Tile[] = [];
  for (let y = Math.max(0, Math.floor(top / TILE)); y < across && y * TILE < top + height; y += 1) {
    for (let x = Math.floor(left / TILE); x * TILE < left + width; x += 1) {
      const column = ((x % across) + across) % across;
      tiles.push({ address: `https://${TILE_HOST}/${view.zoom}/${column}/${y}.png`, left: x * TILE - left, top: y * TILE - top });
    }
  }
  return tiles;
}
