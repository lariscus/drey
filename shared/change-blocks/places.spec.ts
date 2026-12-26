import { describe, expect, it } from 'vitest';
import { keepEachLineEnding, toLf } from '../line-endings';
import { placesBetween, withoutPlace } from './index';
import { allReplaced, told, visible } from './places.spec-support';

const lines = (...own: string[]): string => `${own.join('\n')}\n`;
const LONG = 'Erst mit dem Nachtzug bis Villach, dann mit dem Bus weiter, der Bus hatte zwei Stunden Verspätung.';
const SHORT = 'Anreise über Nacht, Ankunft mittags; Zimmer klein.';

describe('the blocks of a note', () => {
  it('two equal texts have no place', () => {
    expect(placesBetween('# A\n\ntext\n', '# A\n\ntext\n')).toEqual([]);
  });

  it('a paragraph that keeps half of its words shows the words', () => {
    expect(told('Unsere Reisen der letzten Jahre, damit wir nichts vergessen.\n', 'Unsere Reisen seit 2021, damit wir nichts vergessen.\n')).toEqual([
      'changed paragraph: Unsere Reisen {-der letzten Jahre-}{+seit 2021+}, damit wir nichts vergessen.',
    ]);
  });

  it('a paragraph written anew stands whole, old and new', () => {
    const [place] = visible(`# A\n\n${LONG}\n`, `# A\n\n${SHORT}\n`);
    expect(place).toMatchObject({ kind: 'block', change: 'changed', pieces: null, old: LONG, from: 5, to: 5 + SHORT.length });
  });

  it('half of the words is the limit', () => {
    expect(told('eins zwei drei vier\n', 'eins zwei neu\n')).toEqual(['changed paragraph: eins zwei {-drei vier-}{+neu+}']);
    expect(told('eins zwei drei vier\n', 'eins neu\n')).toEqual(['changed paragraph: eins zwei drei vier => eins neu']);
  });

  it('links, code and formatted words change as a whole', () => {
    expect(told('Siehe [Plan](a.md) und `x = 1` im **alten Haus** dort, wie wir es im Sommer besprochen haben.\n', 'Siehe [Plan](b.md) und `x = 2` im **neuen Haus** dort, wie wir es im Sommer besprochen haben.\n')).toEqual([
      'changed paragraph: Siehe {-[Plan](a.md)-}{+[Plan](b.md)+} und {-`x = 1`-}{+`x = 2`+} im {-**alten Haus**-}{+**neuen Haus**+} dort, wie wir es im Sommer besprochen haben.',
    ]);
  });

  it('every item of a list is a place of its own, nested ones too', () => {
    const before = lines('- Zug nehmen', '  - Karte kaufen', '  - Platz buchen', '- Bus nehmen');
    const now = lines('- Zug nehmen', '  - Karte am Schalter kaufen', '  - Platz buchen', '  - Proviant', '- Bus nehmen');
    expect(told(before, now)).toEqual(['changed item:   - Karte {+am Schalter +}kaufen', 'inserted item:   - Proviant']);
  });

  it('the numbers behind an item put in go with it', () => {
    const before = lines('1. Zug', '2. Bus', '3. Schiff');
    const now = lines('1. Zug', '2. Flug nach Rom', '3. Bus', '4. Schiff');
    expect(told(before, now)).toEqual(['inserted item: 2. Flug nach Rom']);
    expect(withoutPlace(before, now, visible(before, now)[0]!.id)).toBe(before);
  });

  it('a number that nothing explains is a change', () => {
    expect(told(lines('1. Zug', '2. Bus'), lines('1. Zug', '1. Bus'))).toEqual(['changed item: 2. Bus => 1. Bus']);
  });

  it('a moved block is a removal and an insertion', () => {
    expect(told(lines('Eins hier', '', 'Zwei dort', '', 'Drei da'), lines('Zwei dort', '', 'Drei da', '', 'Eins hier'))).toEqual([
      'removed paragraph: Eins hier',
      'inserted paragraph: Eins hier',
    ]);
  });

  it('frontmatter, quotes, callouts, code and HTML are one block each', () => {
    const before = lines('---', 'a: 1', 'b: 2', '---', '> [!note] Halt', '> Text hier', '', '> Zitat eins zwei', '', '```ts', 'let a = 1;', '', 'let b = 2;', '```', '', '<div>', 'eins zwei', '</div>');
    const now = before.replace('a: 1', 'a: 3').replace('Text', 'Worte').replace('Zitat', 'Spruch').replace('b = 2', 'b = 4').replace('zwei\n</div>', 'drei\n</div>');
    expect(visible(before, now).map(({ block }) => block)).toEqual(['frontmatter', 'callout', 'quote', 'code', 'html']);
  });

  it('blank lines and spaces nobody sees are quiet', () => {
    const before = lines('# A', 'Text  hier ', '', '', 'Ende');
    const now = lines('# A', '', 'Text hier', '', 'Ende');
    const places = placesBetween(before, now);
    expect(places.every(({ quiet }) => quiet)).toBe(true);
    expect(allReplaced(now, places)).toBe(before);
  });

  it('one paragraph taken back never runs into its neighbour', () => {
    const before = lines('eins', '', 'zwei', '# H', 'drei');
    const now = lines('eins', '# H', 'drei');
    expect(withoutPlace(before, now, visible(before, now)[0]!.id)).toBe('eins\n\nzwei\n# H\ndrei\n');
  });

  it('code one side never closes makes the rest one place', () => {
    const before = lines('eins', '', '```', 'x', '```', '', 'zwei', '', 'drei');
    const now = lines('eins', '', '```', 'x', '', 'zwei', '', 'drei neu');
    expect(told(before, now)).toHaveLength(1);
    expect(withoutPlace(before, now, visible(before, now)[0]!.id)).toBe(before);
  });

  it('ids hang on the two texts alone, and an unknown one is null', () => {
    const [first] = visible('a b c\n', 'a b d\n');
    expect(visible('a b c\n', 'a b d\n')[0]!.id).toBe(first!.id);
    expect(withoutPlace('a b c\n', 'a b d\n', 'none')).toBeNull();
  });

  it('a file with CRLF is compared as LF and keeps its endings', () => {
    const [before, now] = ['eins\r\n\r\nzwei\r\n', 'eins\r\n\r\nneu\r\n\r\nzwei\r\n'];
    const [place] = visible(toLf(before), toLf(now));
    expect(keepEachLineEnding(now, (text) => withoutPlace(toLf(before), text, place!.id)!)).toBe(before);
  });
});
