import { describe, expect, it } from 'vitest';
import { UnaskedCount, wroteHimself } from './unasked-searches';

describe('the owner’s own words', () => {
  const his = wroteHimself(['Is there a ferry to Norderwiek?', 'With bicycles.']);

  it('are those of one message, in its order, as he wrote them or in small letters', () => {
    expect([his('ferry Norderwiek'), his('ferry norderwiek'), his('Norderwiek'), his('there to')]).toEqual([true, true, true, true]);
    expect([his('Norderwiek ferry'), his('ferry bicycles'), his('ferry ferry'), his('ferr'), his('ferry account')]).toEqual([false, false, false, false, false]);
  });

  it.each(['', '.-.. --- .- -.', '😀😁', 'ferry 😀', 'ferry\u200b', 'ferry, Norderwiek', 'ferry-Norderwiek', 'fErRy', 'Ferry', 'ferry  Norderwiek', 'ferry '])('are not "%s"', (text) => {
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
