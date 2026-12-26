import { describe, expect, it } from 'vitest';
import { type ChangedPlace, placesBetween, withoutPlace } from './index';
import { allReplaced, told, visible } from './places.spec-support';

const table = (...rows: string[]): string => `${[rows[0]!, rows[0]!.replace(/[^|]+/g, ' --- '), ...rows.slice(1)].join('\n')}\n`;

const TRIPS = table(
  '| Jahr | Reise | Bemerkung |',
  '| 2021 | Weißensee | Erst mit dem Nachtzug bis Villach, dann mit dem Bus weiter. |',
  '| 2022 | Rügen | Mit dem Auto, viel Wind und Regen, zwei Tage Sonne. |',
  '| 2023 | Lissabon | Fünf Tage Stadt, ein Tag am Meer. |',
  '| 2024 | Dolomiten | Hüttentour über vier Etappen. |',
);

const column = (text: string, at: number, cells: readonly string[]): string =>
  text
    .trimEnd()
    .split('\n')
    .map((line, i) => {
      const own = line.split('|');
      own.splice(at + 1, 0, ` ${cells[i] ?? 'x'} `);
      return own.join('|');
    })
    .join('\n') + '\n';

const withoutColumn = (text: string, at: number): string => text.replace(/^.*$/gm, (line) => (line === '' ? line : line.split('|').filter((_, i) => i !== at + 1).join('|')));

function part<T extends 'row' | 'column'>(place: ChangedPlace | undefined, type: T): Extract<ChangedPlace['table'], { type: T }> {
  expect(place?.table?.type).toBe(type);
  return place!.table as Extract<ChangedPlace['table'], { type: T }>;
}

describe('the rows of a table', () => {
  it('a changed row is one place with its changed cells alone', () => {
    const now = TRIPS.replace('Rügen', 'Usedom').replace('viel Wind und Regen, zwei Tage Sonne', 'viel Wind und Regen, drei Tage Sonne');
    const places = visible(TRIPS, now);
    expect(places).toHaveLength(1);
    const row = part(places[0], 'row');
    expect([row.row, row.cells.map(({ column: at, before, pieces }) => [at, before, pieces !== null])]).toEqual([
      2,
      [
        [1, 'Rügen', true],
        [2, 'Mit dem Auto, viel Wind und Regen, zwei Tage Sonne.', true],
      ],
    ]);
  });

  it('a cell written anew has no words, its row is still the same row', () => {
    const now = TRIPS.replace('Erst mit dem Nachtzug bis Villach, dann mit dem Bus weiter.', 'Anreise über Nacht.');
    expect(part(visible(TRIPS, now)[0], 'row').cells[0]).toMatchObject({ column: 2, pieces: null, now: 'Anreise über Nacht.' });
  });

  it('a short cell with another word shows old and new in the line, up to 24 characters without a line break', () => {
    const cell = (old: string, now: string): unknown => part(visible(table('| A | B |', `| Zelt | ${old} |`), table('| A | B |', `| Zelt | ${now} |`))[0], 'row').cells[0]!.pieces?.map(({ kind, text }) => [kind, text]) ?? null;
    expect(cell('2', '3')).toEqual([['removed', '2'], ['inserted', '3']]);
    expect(cell('x'.repeat(24), 'y'.repeat(24))).not.toBeNull();
    expect(cell('x'.repeat(24), 'y'.repeat(25))).toBeNull();
    expect(cell('x'.repeat(25), 'y')).toBeNull();
    expect(cell('eins<br>zwei', 'drei')).toBeNull();
  });

  it('new and removed rows are one place each', () => {
    const now = TRIPS.replace(/^\| 2022.*\n/m, '') + '| 2025 | Kopenhagen | Mit dem Fahrrad durch die Stadt. |\n';
    expect(told(TRIPS, now)).toEqual([
      'removed table row: | 2022 | Rügen | Mit dem Auto, viel Wind und Regen, zwei Tage Sonne. |',
      'inserted table row: | 2025 | Kopenhagen | Mit dem Fahrrad durch die Stadt. |',
    ]);
    expect(part(visible(TRIPS, now)[0], 'row')).toMatchObject({ row: null, after: 1 });
  });

  it('a column changed in every row stays row by row', () => {
    const now = TRIPS.replace(/\| ([^|]*) \|$/gm, (line, cell: string) => (/Bemerkung|---/.test(cell) ? line : '| Kurz gefasst. |'));
    expect(visible(TRIPS, now).map(({ kind, change }) => `${change} ${kind}`)).toEqual(Array(4).fill('changed row'));
  });

  it('equal rows twice: only the one too many is a place', () => {
    const before = table('| A | B |', '| x | 1 |', '| x | 1 |', '| y | 2 |');
    const now = table('| A | B |', '| x | 1 |', '| x | 1 |', '| x | 1 |', '| y | 2 |');
    expect(told(before, now)).toEqual(['inserted table row: | x | 1 |']);
    expect(withoutPlace(before, now, visible(before, now)[0]!.id)).toBe(before);
  });

  it('one row moved among many is a removal and an insertion', () => {
    const rows = Array.from({ length: 8 }, (_, i) => `| ${i} | Ort ${i} |`);
    const moved = [...rows.slice(1, 6), rows[0]!, ...rows.slice(6)];
    expect(told(table('| Nr | Ort |', ...rows), table('| Nr | Ort |', ...moved))).toEqual(['removed table row: | 0 | Ort 0 |', 'inserted table row: | 0 | Ort 0 |']);
  });
});

describe('the columns of a table', () => {
  it('a new column is one place, whatever its cells', () => {
    const now = column(TRIPS, 1, ['Kosten', '---', '300', '200', '900', '400']);
    const places = visible(TRIPS, now);
    expect(told(TRIPS, now)).toEqual(['inserted table column: Kosten']);
    expect(withoutPlace(TRIPS, now, places[0]!.id)).toBe(TRIPS);
  });

  it('a removed column is one place and knows its cells', () => {
    const now = withoutColumn(TRIPS, 1);
    const [place] = visible(TRIPS, now);
    expect(part(place, 'column')).toMatchObject({ column: null, beforeColumn: 1, after: 0, cells: ['Reise', 'Weißensee', 'Rügen', 'Lissabon', 'Dolomiten'] });
    expect(withoutPlace(TRIPS, now, place!.id)).toBe(TRIPS);
  });

  it('a renamed or newly aligned column is one place', () => {
    expect(told(TRIPS, TRIPS.replace('Reise', 'Ziel'))).toEqual(['changed table column: Reise => Ziel']);
    const aligned = TRIPS.replace('--- |', '--: |');
    expect(told(TRIPS, aligned)).toEqual(['changed table column: Jahr => Jahr']);
    expect(withoutPlace(TRIPS, aligned, visible(TRIPS, aligned)[0]!.id)).toBe(TRIPS);
  });

  it('a new column and a changed row keep apart', () => {
    const now = column(TRIPS, 1, ['Kosten', '---', '300', '200', '900', '400']).replace('Rügen', 'Usedom');
    const [added, row] = visible(TRIPS, now);
    expect([added!.kind, row!.kind]).toEqual(['column', 'row']);
    expect(withoutPlace(TRIPS, now, added!.id)).toBe(TRIPS.replace('Rügen', 'Usedom'));
    expect(withoutPlace(TRIPS, now, row!.id)).toBe(now.replace('Usedom', 'Rügen'));
  });

  it('a removed row comes back in the columns of now', () => {
    const now = column(TRIPS.replace(/^\| 2022.*\n/m, ''), 1, ['Kosten', '---', '300', '900', '400']);
    const row = visible(TRIPS, now).find(({ kind }) => kind === 'row');
    expect(withoutPlace(TRIPS, now, row!.id)).toContain('| 2022 |  | Rügen | Mit dem Auto');
  });
});

describe('a table code cannot match is one place as a whole', () => {
  const reasonOf = (before: string, now: string): unknown => {
    const places = visible(before, now);
    expect(places).toHaveLength(1);
    expect(withoutPlace(before, now, places[0]!.id)).toBe(before);
    return places[0]!.kind === 'table' ? places[0]!.table : places[0]!.kind;
  };

  it('fewer than half of the columns found again', () => {
    expect(reasonOf(TRIPS, table('| Ort | Preis | Dauer |', '| Rom | 100 | 3 |', '| Oslo | 300 | 5 |'))).toEqual({ type: 'whole', reason: 'columns' });
  });

  it('fewer than half of the rows found again', () => {
    const now = table('| Jahr | Reise | Bemerkung |', '| 1999 | Rom | Heiß. |', '| 1998 | Oslo | Kalt. |', '| 2024 | Dolomiten | Hüttentour über vier Etappen. |');
    expect(reasonOf(TRIPS, now)).toEqual({ type: 'whole', reason: 'rows' });
  });

  it('sorted anew', () => {
    const [head, dashes, ...rows] = TRIPS.trimEnd().split('\n');
    expect(reasonOf(TRIPS, `${[head, dashes, ...rows.reverse()].join('\n')}\n`)).toEqual({ type: 'whole', reason: 'order' });
  });

  it('broken syntax: the row of dashes is gone', () => {
    expect(reasonOf(TRIPS, TRIPS.replace(/^\| ---.*\n/m, ''))).toEqual({ type: 'whole', reason: 'syntax' });
  });
});

describe('hard cells', () => {
  it('escaped pipes, code with pipes, links and empty cells stay in their cell', () => {
    const before = table('| A | B | C |', '| a \\| b | `x \\| y` |  |', '| [L](u.md) | **fett** | c |');
    const now = before.replace('a \\| b', 'a \\| c').replace('u.md', 'v.md').replace('|  |', '| neu |');
    expect(told(before, now)).toEqual(['changed table row: a \\| b => a \\| c;  => neu', 'changed table row: [L](u.md) => [L](v.md)']);
    expect(visible(before, now).reduceRight((text, place) => withoutPlace(before, text, place.id)!, now)).toBe(before);
  });

  it('padding and the length of the dashes are quiet', () => {
    const now = TRIPS.replace(/\| --- /g, '|-------').replace(/\| 2021 \| Weißensee {0,}/, '|2021   |   Weißensee');
    expect(told(TRIPS, now)).toEqual([]);
    expect(allReplaced(now, placesBetween(TRIPS, now))).toBe(TRIPS);
  });

  it('rows without outer pipes and rows too short or too long', () => {
    const before = 'A | B\n--- | ---\n1 | 2\n3 | 4\n5 |\n';
    const now = '| A | B |\n|---|---|\n| 1 | 2 | 9 |\n| 3 | 5 |\n| 5 | 6 |\n';
    expect(told(before, now)).toEqual(['changed table row: 4 => 5', 'changed table row:  => 6']);
    expect(allReplaced(now, placesBetween(before, now))).toBe(before);
  });

  it('a line without a pipe under the last row is text, as in the editor', () => {
    const rows = '| A | B |\n|---|---|\n| 1 | 2 |\n';
    expect(told(`${rows}Ein Satz darunter.\n`, `${rows}Ein Satz direkt darunter.\n`)).toEqual(['changed paragraph: Ein Satz {+direkt +}darunter.']);
  });

  it('500 rows, every one changed, and very long cells take less than two seconds', () => {
    const long = Array.from({ length: 400 }, (_, i) => `wort${i % 90}`).join(' ');
    const rows = Array.from({ length: 500 }, (_, i) => `| ${i % 250} | Ort ${i} | ${i < 5 ? long : `Text ${i} mit einigen Worten darin`} |`);
    const before = table('| Nr | Ort | Text |', ...rows);
    const now = table('| Nr | Ort | Text |', ...rows.map((row) => row.replace(/(wort7|einigen) /g, 'anderen ')));
    const start = performance.now();
    expect(visible(before, now)).toHaveLength(500);
    const took = performance.now() - start;
    expect(took, `${Math.round(took)} ms`).toBeLessThan(2000);
  });
});
