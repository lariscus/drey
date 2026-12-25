import { describe, expect, it } from 'vitest';
import { placeOffCursor, type ScreenArea } from './start-up';

const window = (x: number, y: number): ScreenArea => ({ x, y, width: 1280, height: 800 });

/** Whether the pointer is over the window once it stands at `place`. */
const under = (place: { x: number; y: number }, win: ScreenArea, cursor: { x: number; y: number }): boolean =>
  cursor.x >= place.x && cursor.x < place.x + win.width && cursor.y >= place.y && cursor.y < place.y + win.height;

describe('the place of a test window off the real mouse pointer', () => {
  it('stays where the pointer is not over it', () => {
    expect(placeOffCursor(window(100, 100), { x: 50, y: 50 }, { x: 0, y: 0, width: 2560, height: 1400 })).toBeNull();
  });

  it('goes where it is whole on its display', () => {
    expect(placeOffCursor(window(640, 300), { x: 700, y: 500 }, { x: 0, y: 0, width: 2560, height: 1400 })).toEqual({ x: 748, y: 300 });
  });

  it.each([
    { screen: 'a small one', area: { x: 0, y: 0, width: 1024, height: 768 }, at: window(0, 0) },
    { screen: 'a larger one', area: { x: 0, y: 0, width: 1707, height: 1019 }, at: window(213, 109) },
  ])('leaves a pointer resting in the middle of $screen, though it is not whole there', ({ area, at }) => {
    const cursor = { x: area.width / 2, y: area.height / 2 };
    const place = placeOffCursor(at, cursor, area);
    expect(place).not.toBeNull();
    expect(under(place!, at, cursor)).toBe(false);
  });

  it('never goes mostly onto another display', () => {
    const area = { x: 0, y: 0, width: 1707, height: 1019 };
    const place = placeOffCursor(window(400, 109), { x: 1500, y: 533 }, area, [{ x: 1707, y: 0, width: 1920, height: 1080 }]);
    expect(place).toEqual({ x: 172, y: 109 });
  });
});
