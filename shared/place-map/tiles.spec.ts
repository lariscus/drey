import { describe, expect, it } from 'vitest';
import { movedBy, pointOn, tilesOn, viewOfAll, zoomedBy, type MapView } from './index';
import { ZOOM_MOST } from './tiles';

const SIZE = { width: 600, height: 380 };
const TOKYO = { lat: 35.7148, lon: 139.7967 };
const inside = (view: MapView, place: { lat: number; lon: number }): boolean => {
  const { x, y } = pointOn(view, SIZE, place);
  return x > 0 && x < SIZE.width && y > 0 && y < SIZE.height;
};

describe('the arithmetic of the map', () => {
  // floor((lon + 180) / 360 * 2^z) and floor((1 - asinh(tan(lat)) / pi) / 2 * 2^z), the formula of the OpenStreetMap wiki.
  it.each([
    ['Tokyo', TOKYO, 14],
    ['Rio', { lat: -22.9519, lon: -43.2105 }, 11],
    ['a place beside zero', { lat: 1, lon: -1 }, 5],
  ])('shows the tile of %s in the middle', (_name, place, zoom) => {
    const across = 2 ** zoom;
    const x = Math.floor(((place.lon + 180) / 360) * across);
    const y = Math.floor(((1 - Math.asinh(Math.tan((place.lat * Math.PI) / 180)) / Math.PI) / 2) * across);
    expect(tilesOn({ ...place, zoom }, { width: 1, height: 1 }).map(({ address }) => address)).toEqual([`https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`]);
  });

  it.each([
    ['one place, with the streets around it', [TOKYO]],
    ['a day in a town', [TOKYO, { lat: 35.6764, lon: 139.6993 }, { lat: 35.6586, lon: 139.7454 }]],
    ['two continents', [TOKYO, { lat: -22.95, lon: -43.21 }]],
    ['both sides of the date line', [{ lat: -17.8, lon: 178 }, { lat: -13.8, lon: -172 }]],
  ])('fits %s', (_name, places) => {
    const view = viewOfAll(places, SIZE);
    expect(places.every((place) => inside(view, place))).toBe(true);
    expect(view.zoom).toBeLessThan(ZOOM_MOST);
  });

  it('comes as close as the date line allows', () => {
    expect(viewOfAll([{ lat: 0, lon: 179.9 }, { lat: 0, lon: -179.9 }], SIZE).zoom).toBeGreaterThan(8);
  });

  it('keeps what lies under the pointer when it zooms, and goes no closer than there are pictures', () => {
    const view = { ...TOKYO, zoom: 12 };
    const place = { lat: 35.75, lon: 139.72 };
    const { x, y } = pointOn(view, SIZE, place);
    const after = pointOn(zoomedBy(view, 1, { x: x - SIZE.width / 2, y: y - SIZE.height / 2 }), SIZE, place);
    expect(after.x).toBeCloseTo(x, 3);
    expect(after.y).toBeCloseTo(y, 3);
    expect(zoomedBy({ ...TOKYO, zoom: ZOOM_MOST }, 1).zoom).toBe(ZOOM_MOST);
  });

  it('moves with the hand, and asks only for the pictures that are seen', () => {
    const view = { ...TOKYO, zoom: 12 };
    const [before, after] = [pointOn(view, SIZE, TOKYO), pointOn(movedBy(view, 40, -30), SIZE, TOKYO)];
    expect([after.x - before.x, after.y - before.y].map(Math.round)).toEqual([40, -30]);
    for (const { left, top } of tilesOn(view, SIZE)) {
      expect(left > -256 && left < SIZE.width && top > -256 && top < SIZE.height).toBe(true);
    }
  });
});
