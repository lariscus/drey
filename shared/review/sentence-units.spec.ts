import { describe, expect, it } from 'vitest';
import { MrsfSidecar } from './mrsf-sidecar';
import { isSuggestion, placesOf } from './mrsf-types';
import { unitsOf, wholeSentences } from './sentence-units';
import { applySuggestion } from './suggestions';
import { writeChange } from './change-store';
import { proposeTrackedChanges } from './tracked-changes';

const texts = (text: string): string[] => unitsOf(text).map((unit) => text.slice(unit.from, unit.to));

/** The places of the change from `base` to `after`, as old text → new text. */
const placesFrom = (base: string, after: string): [string, string][] =>
  proposeTrackedChanges(base, after).map((place) => [base.slice(place.from, place.to), place.proposed]);

/** Where a place acts: an insertion at its point, a replacement over its passage. */
const actsAt = (c: { from: number; to: number; insertAfter: boolean }): number => (c.insertAfter ? c.to : c.from);

/** Every place applied, last first by where it acts, as Accept does. */
function applyAll(text: string, changes: ReturnType<typeof proposeTrackedChanges>): string {
  return [...changes]
    .sort((a, b) => actsAt(b) - actsAt(a))
    .reduce(
      (acc, c) =>
        applySuggestion(acc, c, { id: 'x', author: '', timestamp: '', text: '', resolved: false, x_drey_proposed: c.proposed, ...(c.insertAfter ? { x_drey_insert: 'after' as const } : {}) }),
      text,
    );
}

describe('unitsOf — the sentences, headings, rows and lines of a note', () => {
  it('cuts prose at . ! ? : followed by whitespace, without the space between', () => {
    expect(texts('One. Two! Three? Four: five.\n')).toEqual(['One.', 'Two!', 'Three?', 'Four:', 'five.']);
  });

  it('a . after a number, a single letter or an abbreviation ends nothing', () => {
    expect(texts('Am 3. Mai kommt z. B. Herr Dr. Meier, bzw. ein anderer. Dann Ende.')).toEqual([
      'Am 3. Mai kommt z. B. Herr Dr. Meier, bzw. ein anderer.',
      'Dann Ende.',
    ]);
    expect(texts('Version 1.5 is out.')).toEqual(['Version 1.5 is out.']);
  });

  it('a sentence goes on over a soft line break, never over a blank line', () => {
    expect(texts('First half\nsecond half. Next.\n\nOther paragraph.')).toEqual(['First half\nsecond half.', 'Next.', 'Other paragraph.']);
  });

  it('a list item with its continuation lines, and the lines of one quote, are cut together', () => {
    expect(texts('- One item is\n  wrapped here. Second.\n- Next item.\n')).toEqual(['One item is\n  wrapped here.', 'Second.', 'Next item.']);
    expect(texts('> A quote is\n> wrapped here.\n>\n> Another one.\n')).toEqual(['A quote is\n> wrapped here.', 'Another one.']);
    expect(texts('> - first item\n> - second item\n>   wrapped on\n')).toEqual(['first item', 'second item\n>   wrapped on']);
  });

  it('a heading, a table row, a rule and a line in a code fence are one unit each; a list item is cut on its own', () => {
    const note = ['---', 'title: A. B', '---', '# Head. Line', '- Item one. Item two.', '| a. b | c |', '```', 'x. y', '```', '***', 'Prose.'].join('\n');
    expect(texts(note)).toEqual(['---', 'title: A. B', '---', 'Head. Line', 'Item one.', 'Item two.', '| a. b | c |', '```', 'x. y', '```', '***', 'Prose.']);
  });
});

describe('a rewritten sentence is one place (D-280)', () => {
  it('a single swapped word stays a word place', () => {
    expect(placesFrom('It takes two days. Then it ends.\n', 'It takes three days. Then it ends.\n')).toEqual([['two', 'three']]);
  });

  it('one contiguous run inside a sentence stays one word-level place', () => {
    expect(placesFrom('The owner exports the board today.\n', 'The owner prints a list today.\n')).toEqual([['exports the board', 'prints a list']]);
  });

  it('two separate words changed in one sentence give one place over the sentence', () => {
    expect(placesFrom('Intro. It takes two days and one night. Outro.\n', 'Intro. It takes three days and two nights. Outro.\n')).toEqual([
      ['It takes two days and one night.', 'It takes three days and two nights.'],
    ]);
  });

  it('changes in two different sentences of one line give two places', () => {
    expect(placesFrom('It takes two days. Then it is long.\n', 'It takes three days. Then it is short.\n')).toEqual([
      ['two', 'three'],
      ['long', 'short'],
    ]);
  });

  it('a list item and a heading line are one place at most, their marker kept', () => {
    expect(placesFrom('# The old title is big\n\n- the red one stays here\n', '# The new title is small\n\n- the blue one stays there\n')).toEqual([
      ['The old title is big', 'The new title is small'],
      ['the red one stays here', 'the blue one stays there'],
    ]);
  });

  it('a table row and a line inside a code fence are one place each', () => {
    const base = '| id | old | x | first |\n\n```\nlet x = a + b;\n```\n';
    const after = '| id | new | x | second |\n\n```\nlet y = a + c;\n```\n';
    expect(placesFrom(base, after)).toEqual([
      ['| id | old | x | first |', '| id | new | x | second |'],
      ['let x = a + b;', 'let y = a + c;'],
    ]);
  });

  it('an insertion and a swap in one sentence are one place; accepting every place gives the proposed text', () => {
    const base = '# A\n\nThe timer runs. It stops at noon.\n\n## B\n\nNothing else.\n';
    const after = '# A\n\nThe long timer runs fast. It stops at noon.\n\n## B\n\nNothing at all.\n';
    const places = proposeTrackedChanges(base, after);
    expect(places.map((place) => [place.section, base.slice(place.from, place.to), place.proposed, place.insertAfter])).toEqual([
      ['A', 'The timer runs.', 'The long timer runs fast.', false],
      ['B', 'else', 'at all', false],
    ]);
    expect(applyAll(base, places)).toBe(after);
  });

  it.each([
    ['an insertion after a changed list item', '- a b c\n- d e\n', '- a X c\n- new\n- d e\n'],
    ['an insertion after a changed line of prose', 'Alpha beta gamma.\nDelta.\n', 'Alpha BETA gamma.\nNew.\nDelta.\n'],
    ['an insertion beside a changed line', 'One two three.\nFour five.\n', 'One 2 three.\nAdded line.\nFour five.\n'],
    ['unrelated sentences with insertions', 'A cat sat. A dog ran.\n\nThe end is near.\n', 'A black cat sat. A dog ran fast.\n\nThe end is here. Truly.\n'],
    ['the deletion of a whole line', 'Keep.\nDrop this line.\nKeep too.\n', 'Keep.\nKeep too.\n'],
    ['a change at the end without a final newline', 'First line.\nLast words here', 'First line.\nLast changed words there'],
    ['a hard-wrapped list item', '- item one is\n  wrapped here and red.\n', '- item two is\n  wrapped here and blue.\n'],
    ['a quote over two lines', '> quoted one is\n> wrapped and red.\n', '> quoted two is\n> wrapped and blue.\n'],
  ])('round trip: %s — every place applied gives exactly the proposed text', (_name, base, after) => {
    expect(applyAll(base, proposeTrackedChanges(base, after))).toBe(after);
  });

  it('a hard-wrapped sentence of a list item or a quote changed in two runs is one place', () => {
    expect(placesFrom('- item one is\n  wrapped here and red.\n', '- item two is\n  wrapped here and blue.\n')).toEqual([
      ['item one is\n  wrapped here and red.', 'item two is\n  wrapped here and blue.'],
    ]);
    expect(placesFrom('> quoted one is\n> wrapped and red.\n', '> quoted two is\n> wrapped and blue.\n')).toEqual([
      ['quoted one is\n> wrapped and red.', 'quoted two is\n> wrapped and blue.'],
    ]);
  });

  it('places of one change that would overlap or touch are merged', () => {
    expect(wholeSentences('One two. Three four.', [
      { from: 0, to: 3, proposed: 'Uno' },
      { from: 4, to: 7, proposed: 'dos' },
      { from: 7, to: 9, proposed: '! ' },
      { from: 15, to: 19, proposed: 'cuatro' },
    ])).toEqual([{ from: 0, to: 20, proposed: 'Uno dos! Three cuatro.' }]);
  });
});

describe("the owner's case (2026-12-15): three rewrites of one sentence", () => {
  const SENTENCE = 'Titel-Drift: exakter Titel oder Muster? Und was gilt, wenn ein Fenster seinen Titel ändert, während es zu Besuch ist (Browser-Tab, geöffnete Datei)?';
  const BASE = `# Fenster-Gefängnis\n\n## Offene Fragen\n\n${SENTENCE}\n\nRest bleibt.\n`;
  const REWRITES = [
    'Titel-Drift: exakter Titel oder Muster? Offen: was, wenn ein Häftling auf Freigang seinen Titel ändert (Browser-Tab, geöffnete Datei)?',
    'Titel-Drift: exakter Titel so (exakt oder Muster) oder per Prozess. Offen: was, wenn ein Häftling auf Freigang beides ändert (Browser-Tab, geöffnete Datei)?',
    'Titel-Drift: exakter Titel so (exakt oder Muster) oder per Prozess. Offen: was, wenn ein Häftling auf Freigang beides ändert (Browser-Tab, geöffnete Datei) — findet der Einschluss ihn wieder?',
  ];

  it('each rewrite is one place: the old sentences struck, the new ones proposed, as a whole', () => {
    for (const rewrite of REWRITES) {
      const after = BASE.replace(SENTENCE, rewrite);
      const places = proposeTrackedChanges(BASE, after);
      expect(places).toHaveLength(1);
      expect(applyAll(BASE, places)).toBe(after);
      const old = BASE.slice(places[0]!.from, places[0]!.to);
      // The place covers whole sentences — never a word cut out of one.
      expect(SENTENCE.endsWith(old)).toBe(true);
      expect(old.endsWith('Datei)?')).toBe(true);
    }
  });

  it('three calls of one author leave one open change, its one place the last rewrite', () => {
    const sidecar = MrsfSidecar.create('fenster.md');
    for (const rewrite of REWRITES) {
      writeChange(sidecar, BASE, proposeTrackedChanges(BASE, BASE.replace(SENTENCE, rewrite)), { author: 'Pia', why: 'Die Frage ist offen.' });
    }
    const open = sidecar.comments().filter((c) => isSuggestion(c) && !c.resolved);
    expect(open).toHaveLength(1);
    const places = placesOf(open[0]!);
    expect(places).toHaveLength(1);
    expect(SENTENCE.replace(places[0]!.selected_text!, places[0]!.proposed)).toBe(REWRITES[2]);
  });
});

describe('unitsOf and the fence', () => {
  it('reads a block closed by `...`, or opened with a blank after the rule, as body, like every other reader', () => {
    expect(texts('---\nkept\n...\n\nText.\n')).toEqual(['---', 'kept\n...', 'Text.']);
    expect(texts('--- \nkept\n---\n')).toEqual(['---', 'kept', '---']);
  });
});
