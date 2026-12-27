import { allSpansIn } from './find-text';

const marked = (text: string, term: string): string[] =>
  allSpansIn(text, { term, caseSensitive: false, regex: false, wholeWord: false }, 10).map(([from, length]) => text.slice(from, from + length));

describe('find in a line of a terminal', () => {
  it('finds a term accents aside and marks the letters as they stand, behind letters that fold shorter too', () => {
    // The first word writes its accent as a sign of its own, so the folded line is shorter than the line.
    expect(marked('Zu\u0308rich: \u00dcberweisung', 'uberweisung')).toEqual(['\u00dcberweisung']);
    expect(marked('Zu\u0308rich', 'zuri')).toEqual(['Zu\u0308ri']);
  });
});
