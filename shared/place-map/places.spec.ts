import { describe, expect, it } from 'vitest';
import { GROUP_COLOURS, placeAddress, placesOf, readPlaces } from './index';

describe('the lines of a map block', () => {
  it.each([
    ['with a group', 'Ueno Park | 35.7156, 139.7745 | Day 1', { name: 'Ueno Park', lat: 35.7156, lon: 139.7745 }, 'Day 1'],
    ['without a group', 'Ueno Park | 35.7156, 139.7745', { name: 'Ueno Park', lat: 35.7156, lon: 139.7745 }, null],
    ['with an empty group', 'Ueno Park | 35.7156, 139.7745 |', { name: 'Ueno Park', lat: 35.7156, lon: 139.7745 }, null],
    ['south and west', 'Rio|-22.95,-43.21|a', { name: 'Rio', lat: -22.95, lon: -43.21 }, 'a'],
  ])('%s', (_case, line, place, group) => {
    const { groups, wrong } = readPlaces(line);
    expect(wrong).toEqual([]);
    expect(groups).toEqual([{ name: group, colour: 0, places: [{ number: 1, ...place }] }]);
  });

  it.each([
    ['no position', 'Ueno Park'],
    ['a decimal comma', 'Ueno Park | 35,7156, 139,7745'],
    ['one number', 'Ueno Park | 35.7156'],
    ['no name', ' | 35.7156, 139.7745'],
    ['a latitude beyond the pole', 'x | 139.7745, 35.7156'],
    ['a longitude beyond the date line', 'x | 35.7, 180.5'],
    ['a fourth part', 'x | 35.7, 139.7 | Day 1 | more'],
  ])('is wrong: %s', (_case, line) => {
    const list = readPlaces(`A | 1, 2\n\n${line}\r\nB | 3, 4`);
    expect(list.wrong).toEqual([{ line: 3, text: line.trim() }]);
    expect(placesOf(list).map(({ number, name }) => [number, name])).toEqual([[1, 'A'], [2, 'B']]);
  });

  it('keeps the numbers of the block when a group comes back, and begins the colours again after the last', () => {
    const { groups } = readPlaces(['A | 1, 1 | one', 'B | 1, 1 | two', 'C | 1, 1 | one', ...Array.from({ length: GROUP_COLOURS - 1 }, (_, at) => `x | 1, 1 | g${at}`)].join('\n'));
    expect(groups[0]!.places.map(({ number }) => number)).toEqual([1, 3]);
    expect(groups.at(-1)!.colour).toBe(0);
  });
});

it('opens a place in Google Maps by its position', () => {
  expect(placeAddress({ lat: -22.95, lon: 139.7967 })).toBe('https://www.google.com/maps/search/?api=1&query=-22.95,139.7967');
});
