import { expect, it } from 'vitest';
import { Pause } from './pause';

const LOUD = 0.1;
/** The quiet end of a sentence. */
const LOW = 0.015;
const sound = (pause: Pause, seconds: number, loudness: number): void => {
  for (let tenth = 0; tenth < seconds * 10; tenth++) {
    pause.sound(loudness);
  }
};

it('counts from the last sound, however late the words come', () => {
  const pause = new Pause();
  sound(pause, 3, LOUD);
  pause.told(1, true);
  sound(pause, 1.8, 0);
  pause.told(3.5, true); // the computer was busy: the last words come now
  expect(pause.length).toBe(1.8);
});

it('counts from the quiet end of a sentence, and begins anew when he speaks on', () => {
  const pause = new Pause();
  sound(pause, 3, LOUD);
  sound(pause, 0.5, LOW);
  sound(pause, 1.5, 0);
  expect(pause.length).toBe(1.5);
  sound(pause, 0.1, LOUD);
  expect(pause.length).toBe(0);
});

it('knows a voice too quiet to be loud by its words', () => {
  const pause = new Pause();
  sound(pause, 8, 0.005);
  pause.told(5, true);
  expect(pause.length).toBe(0); // the computer is busy: he may have spoken all the time since
  pause.told(7, false);
  expect(pause.length).toBe(2);
});

it('is not held up by a fan: no word comes for so long', () => {
  const pause = new Pause();
  sound(pause, 3, LOUD);
  pause.told(3, true);
  sound(pause, 3.1, 0.03);
  expect(pause.length).toBe(0);
  pause.told(6.1, false);
  expect(pause.length).toBe(2);
});
