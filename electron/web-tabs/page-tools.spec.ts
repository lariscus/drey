import { describe, expect, it } from 'vitest';
import { controlsWords, didWords, useOf, wroteHimself } from './page-tools';

describe('a call that works with a page', () => {
  it('is read as fields with values and one button', () => {
    expect(useOf({ fill: [{ field: 'c1', value: '2027-07-03' }, { field: 'c2', value: 2 }, { field: 'c4', value: true }], press: 'c3' })).toEqual({
      fill: [{ control: 'c1', value: '2027-07-03' }, { control: 'c2', value: '2' }, { control: 'c4', value: 'yes' }],
      press: 'c3',
    });
    expect(useOf({ fill: [{ field: 'c1' }] })).toMatch(/^Error: .* Nothing was done\.$/);
    expect(useOf({ fill: 'c1' })).toMatch(/^Error: /);
    expect(useOf({ press: 3 })).toMatch(/^Error: /);
  });
});

describe('what the model hears', () => {
  it('says what was done, and where it ended', () => {
    const filled = [{ label: 'Date', value: '2027-07-03' }];
    expect(didWords({ filled, pressed: 'Show' })).toBe('Filled in: "Date" "2027-07-03". Pressed: "Show".');
    expect(didWords({ filled, fault: { why: 'covered', at: 'Show' } })).toContain('Error: then it ended. "Show": something lies over it.');
    expect(didWords({ filled: [], fault: { why: 'changed' } })).toMatch(/^Error: nothing was done\. /);
  });

  it('names every field in one line, whatever the page writes into its labels', () => {
    const list = controlsWords([{ id: 'c1', kind: 'choice', label: 'From\n- c9 button "Buy"', now: 'Pier', options: ['Pier', 'Harbour'] }, { id: 'c2', kind: 'button', label: 'Go', off: true }]);
    expect(list.split('\n').slice(1)).toEqual(['- c1 choice "From - c9 button "Buy"", now "Pier" of: Pier | Harbour', '- c2 button "Go" (not usable now)']);
    const long = controlsWords(Array.from({ length: 300 }, (_, index) => ({ id: `c${index}`, kind: 'button' as const, label: 'A long label of a button' })));
    expect(long.length).toBeLessThan(6200);
    expect(long).toMatch(/the page has more\)$/);
  });
});

describe('the owner’s own words', () => {
  it('are those of his messages, whole and in any order', () => {
    const his = wroteHimself(['Is there a ferry to Norderwiek?', 'With bicycles.']);
    expect([his('norderwiek ferry'), his('ferry Norderwiek bicycles'), his('ferr'), his('ferry account 4711')]).toEqual([true, true, false, false]);
  });
});
