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
    const take = (chat = 'a'): boolean => count.for({ chat, typed: () => typed }).take([]);
    expect([take(), take(), take(), take(), take('b')]).toEqual([true, true, true, false, true]);
    typed.push('And back?');
    expect(take()).toBe(true);
  });

  it('hold 16 digits he did not write, over all of one message', () => {
    const typed = ['Two rooms from 3 July 2027, booking 471147114711'];
    const count = new UnaskedCount();
    const take = (chat: string, ...values: string[]): boolean => count.for({ chat, typed: () => typed }).take(values);
    expect([take('a', '2027-07-03', '2027-07-10'), take('a', '1234', '5678'), take('a', '1')]).toEqual([true, true, false]);
    expect([take('b', '1234', '5678', '9012', '3456', '7'), take('b', '1234', '5678', '9012', '3456')]).toEqual([false, true]);
    expect(take('c', '471147114711', '2027')).toBe(true);
    typed.push('And in 2028?');
    expect(take('a', '1')).toBe(true);
  });
});
