import { describe, expect, it } from 'vitest';
import { MrsfSidecar } from './mrsf-sidecar';
import { placesOf, type ChangePlace } from './mrsf-types';
import { contextOf, inRecordedOrder, locatePlaces } from './place-fit';
import { spanOf } from './text-positions';

/** A place over the `nth` occurrence of `selected` in `base`, recorded the way the store writes it — context included. */
function recorded(base: string, selected: string, proposed: string, nth = 0, insertAfter = false): ChangePlace {
  let at = base.indexOf(selected);
  for (let i = 0; i < nth; i++) {
    at = base.indexOf(selected, at + 1);
  }
  const context = contextOf(base, at, at + selected.length);
  return { ...spanOf(base, at, at + selected.length), selected_text: selected, proposed, insertAfter, before: context.before, after: context.after };
}

/** The same place as a sidecar written before the row has it: no context. */
const withoutContext = ({ before: _b, after: _a, ...place }: ChangePlace): ChangePlace => place;

const at = (text: string, selected: string, nth = 0): { from: number; to: number } => {
  let from = text.indexOf(selected);
  for (let i = 0; i < nth; i++) {
    from = text.indexOf(selected, from + 1);
  }
  return { from, to: from + selected.length };
};

describe('contextOf — the text around a place on its own line', () => {
  it('up to 32 characters on each side, less at the line’s ends', () => {
    expect(contextOf('Wir brauchen zwei Leute, zwei Tage lang.\n', 13, 17)).toEqual({ before: 'Wir brauchen ', after: ' Leute, zwei Tage lang.' });
    const long = `${'a'.repeat(40)} zwei ${'b'.repeat(40)}`;
    expect(contextOf(long, 41, 45)).toEqual({ before: `${'a'.repeat(31)} `, after: ` ${'b'.repeat(31)}` });
  });

  it('a whole line takes the previous and the next non-blank line, trimmed, with the line break toward it', () => {
    expect(contextOf('  Vorher.  \n\nGanze Zeile.\n\n  Nachher.\n', 13, 25)).toEqual({ before: 'Vorher.\n', after: '\nNachher.' });
  });

  it('an insertion after a whole line: its passage ends at the insert point, so the context after is what follows it', () => {
    const text = 'Erste Zeile.\nZweite Zeile.\n';
    expect(contextOf(text, 0, 13)).toEqual({ before: '', after: 'Zweite Zeile.' });
  });
});

describe('locatePlaces — context, not coordinates (D-280)', () => {
  it('same column on another line: "zwei" of the first item overwritten, the second item’s "zwei" does not take the change', () => {
    const base = '- zwei Tage.\n- zwei Leute.\n';
    const place = recorded(base, 'zwei', 'drei');
    expect(locatePlaces([place], base)).toEqual([at(base, 'zwei')]);
    expect(locatePlaces([place], base.replace('- zwei Tage.', '- vier Tage.'))).toBeNull();
    const capital = 'Zwei Tage.\n\nZwei Leute.\n';
    expect(locatePlaces([recorded(capital, 'Zwei', 'Drei')], capital.replace('Zwei Tage.', 'Vier Tage.'))).toBeNull();
  });

  it('same line: the first "zwei" overwritten, the other one on that line does not take the change', () => {
    const base = 'Wir brauchen zwei Leute, zwei Tage lang.\n';
    expect(locatePlaces([recorded(base, 'zwei', 'drei')], base.replace('brauchen zwei', 'brauchen drei'))).toBeNull();
  });

  it('a word that occurs twice is found again after a line was added above', () => {
    const base = 'Es dauert zwei Tage.\n\nWir brauchen zwei Leute.\n';
    const second = recorded(base, 'zwei', 'drei', 1);
    const shifted = `Neu oben.\n${base}`;
    expect(locatePlaces([second], shifted)).toEqual([at(shifted, 'zwei', 1)]);
  });

  it('stale coordinates holding the same words by chance do not count: the context finds the real place (1c)', () => {
    const base = '- zwei Tage.\n- zwei Leute.\n';
    const first = recorded(base, 'zwei', 'drei');
    const shifted = `- zwei Jahre.\n${base}`;
    // Line 1, columns 2-6 hold "zwei" again — of "Jahre"; its context says it is not the place.
    expect(locatePlaces([first], shifted)).toEqual([at(shifted, 'zwei', 1)]);
    // Where the editor carried it, the same words count: same text, same place.
    expect(locatePlaces([first], shifted, [at(shifted, 'zwei', 1)])).toEqual([at(shifted, 'zwei', 1)]);
  });

  it('re-indenting the line changes the context before: not found, by rule', () => {
    const base = 'Es dauert zwei Tage.\n\nWir brauchen zwei Leute.\n';
    const place = recorded(base, 'zwei', 'drei');
    expect(locatePlaces([place], `Neu.\n${base.replace('Es dauert', '    Es dauert')}`)).toBeNull();
  });

  it('two identical lines that both match: not found', () => {
    const base = 'Es dauert zwei Tage.\n';
    const place = recorded(base, 'zwei', 'drei');
    expect(locatePlaces([place], `Neu.\nEs dauert zwei Tage.\nEs dauert zwei Tage.\n`)).toBeNull();
  });

  it('a place without a recorded context (written before) is found by the carried and the recorded position only', () => {
    const base = 'Es dauert drei Tage.\n\nWir brauchen zwei Leute.\n';
    const old = withoutContext(recorded(base, 'zwei', 'vier'));
    expect(locatePlaces([old], base)).toEqual([at(base, 'zwei')]);
    expect(locatePlaces([old], `Neu.\n${base}`)).toBeNull();
    expect(locatePlaces([old], `Neu.\n${base}`, [at(`Neu.\n${base}`, 'zwei')])).toEqual([at(`Neu.\n${base}`, 'zwei')]);
  });

  it('a place without a recorded context whose words occur more than once is not found at its recorded place', () => {
    const base = 'Es dauert zwei Tage.\n\nWir brauchen zwei Leute.\n';
    const old = withoutContext(recorded(base, 'zwei', 'drei', 1));
    expect(locatePlaces([old], base)).toBeNull();
    // Where the editor carried it, it still is.
    expect(locatePlaces([old], base, [at(base, 'zwei', 1)])).toEqual([at(base, 'zwei', 1)]);
  });

  it('a whole line’s context matches only a whole line: the same words inside a line between the same words do not', () => {
    const base = 'bar\nfoo\nbaz\n';
    const place = recorded(base, 'foo', 'qux');
    expect([place.before, place.after]).toEqual(['bar\n', '\nbaz']);
    expect(locatePlaces([place], 'Neu.\nbarfoobaz\n')).toBeNull();
    expect(locatePlaces([place], 'Neu.\nbar\n\nfoo\nbaz\n')).toEqual([at('Neu.\nbar\n\nfoo\nbaz\n', 'foo')]);
  });

  it('an insertion is found by its anchor text and context under the same rule', () => {
    const base = 'Es dauert zwei Tage.\nDanach.\n';
    const insert = recorded(base, 'Es dauert zwei Tage.\n', 'Neue Zeile.\n', 0, true);
    const shifted = `Oben.\n${base}`;
    expect(locatePlaces([insert], shifted)).toEqual([at(shifted, 'Es dauert zwei Tage.\n')]);
  });

  it('two places, each found by its context, standing in swapped order are refused', () => {
    const text = 'Alpha one.\n\nBeta two.\n\nGamma.\n';
    const first = recorded(text, 'one', '1');
    const second = recorded(text, 'two', '2');
    expect(locatePlaces([first, second], text)).toEqual([at(text, 'one'), at(text, 'two')]);
    expect(locatePlaces([first, second], 'Beta two.\n\nAlpha one.\n\nGamma.\n')).toBeNull();
  });

  it('every place must be found; a replacing place without its text never is, a point without one is', () => {
    const text = 'Alpha one.\n\nBeta two.\n';
    expect(locatePlaces([recorded(text, 'one', '1'), recorded(text, 'two', '2')], 'Alpha one.\n\nGamma.\n')).toBeNull();
    expect(locatePlaces([{ line: 1, end_line: 1, start_column: 0, end_column: 5, proposed: 'x', insertAfter: false }], 'Alpha')).toBeNull();
    expect(locatePlaces([{ selected_text: '', line: 1, end_line: 1, start_column: 0, end_column: 0, proposed: 'x', insertAfter: false }], '')).toEqual([{ from: 0, to: 0 }]);
  });

  it('places are compared where they act: an insertion after a line and a change inside it do not meet; two over one text do', () => {
    const line: ChangePlace = { selected_text: 'Alpha beta', proposed: 'New\n', insertAfter: true };
    const word: ChangePlace = { selected_text: 'beta', proposed: 'B', insertAfter: false };
    expect(inRecordedOrder([line, word], [{ from: 0, to: 10 }, { from: 6, to: 10 }])).toBe(true);
    expect(inRecordedOrder([{ ...line, insertAfter: false }, word], [{ from: 0, to: 10 }, { from: 6, to: 10 }])).toBe(false);
  });

  it('the context survives the sidecar file: quotes, colons, leading and trailing spaces, a tab', () => {
    const sidecar = MrsfSidecar.create('n.md');
    const before = ' "Zitat": a: b \t';
    const after = "\t'x': y  ";
    sidecar.add({
      id: 'c1',
      author: 'Pia',
      timestamp: '2026-12-15T10:00:00Z',
      text: 'Why.',
      resolved: false,
      type: 'suggestion',
      selected_text: 'zwei',
      line: 1,
      x_drey_proposed: 'drei',
      x_drey_before: before,
      x_drey_after: after,
      x_drey_places: [{ selected_text: 'vier', line: 2, x_drey_proposed: 'fünf', x_drey_before: after, x_drey_after: before }],
    });
    const read = MrsfSidecar.parse(sidecar.toString());
    const places = read.ok ? placesOf(read.sidecar.find('c1')!) : [];
    expect(places.map((place) => [place.before, place.after])).toEqual([
      [before, after],
      [after, before],
    ]);
  });
});
