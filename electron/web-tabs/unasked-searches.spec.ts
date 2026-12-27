import { describe, expect, it } from 'vitest';
import { UnaskedCount, wroteHimself } from './unasked-searches';

describe('the owner’s own words', () => {
  const his = wroteHimself(['Is there a ferry to Norderwiek?', 'With bicycles.']);

  it('are those of his messages, whole and in any order', () => {
    expect([his('norderwiek ferry'), his('ferry Norderwiek bicycles'), his('ferry, Norderwiek'), his('ferr'), his('ferry account 4711')]).toEqual([true, true, true, false, false]);
  });

  it.each(['', '.-.. --- .- -.', '😀😁', 'ferry 😀', 'ferry\u200b', 'ferry ... Norderwiek', 'fErRy', 'ferry  Norderwiek', 'ferry-', 'is there a ferry to Norderwiek with bicycles'])('are not "%s"', (text) => {
    expect(his(text)).toBe(false);
  });
});

describe('searches without a question', () => {
  it('are three for each message of his', () => {
    const typed = ['Ferries?'];
    const count = new UnaskedCount();
    const take = (chat = 'a'): boolean => count.for({ chat, typed: () => typed }).take();
    expect([take(), take(), take(), take(), take('b')]).toEqual([true, true, true, false, true]);
    typed.push('And back?');
    expect(take()).toBe(true);
  });
});
