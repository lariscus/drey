import { describe, expect, it } from 'vitest';
import type { TextEdit } from './types';
import { proposedPlaces, proposedUnits, withEdits } from './proposed';

const NOTE = [
  '# Reisen',
  '',
  'Unsere Reisen seit 2021, damit wir nichts vergessen.',
  '',
  '| Jahr | Reise | Bemerkung |',
  '| --- | --- | --- |',
  '| 2022 | Rügen | Viel Wind und Regen, zwei Sonnentage. |',
  '| 2024 | Dolomiten | Vier Etappen, sonst Traumwetter. Nächstes Mal früher buchen. |',
  '',
  'Als Nächstes vielleicht wieder ans Wasser, weil im Sommer immer alles voll ist.',
  '',
  '- Zelt',
  '- Karte',
  '',
  'Ende.',
  '',
].join('\n');

const edit = (old: string, insert: string): TextEdit => {
  const from = NOTE.indexOf(old);
  return { from, to: from + old.length, insert };
};
const at = ({ from, to }: { from: number; to: number }): string => NOTE.slice(from, to);

describe('proposedPlaces', () => {
  it('reads words from the note: what goes stands in the note, what comes is a point after it', () => {
    const places = proposedPlaces(NOTE, [edit('damit wir nichts vergessen', 'damit nichts verloren geht')]);
    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({ kind: 'words', change: 'changed' });
    const pieces = places[0]!.pieces!;
    expect(pieces.filter(({ kind }) => kind !== 'removed').map(at).join('')).toBe('Unsere Reisen seit 2021, damit wir nichts vergessen.');
    expect(pieces.filter(({ kind }) => kind !== 'inserted').map(({ text }) => text).join('')).toBe('Unsere Reisen seit 2021, damit nichts verloren geht.');
    // The struck words first, then the new ones right behind them.
    expect(pieces.some((piece, index) => piece.kind === 'removed' && pieces[index + 1]?.kind === 'inserted')).toBe(false);
    expect(pieces.filter(({ kind }) => kind === 'removed').every(({ from, to }) => from === to)).toBe(true);
  });

  it('shows a paragraph as a whole when fewer than half of the words of the note stay', () => {
    const old = 'Als Nächstes vielleicht wieder ans Wasser, weil im Sommer immer alles voll ist.';
    const [place] = proposedPlaces(NOTE, [edit(old, 'Bis März buchen.')]);
    expect(place).toMatchObject({ kind: 'block', change: 'changed', pieces: null, old: 'Bis März buchen.' });
    expect(at(place!.shown)).toBe(old);
  });

  it('finds the cell in a table, long and short', () => {
    const cellOf = (one: TextEdit) => {
      const table = proposedPlaces(NOTE, [one])[0]!.table;
      return table?.type === 'row' ? table.cells : [];
    };
    const long = cellOf(edit('Nächstes Mal früher buchen.', 'Bis Ende Februar buchen.'));
    expect(long.map(({ column }) => column)).toEqual([2]);
    expect(long[0]!.pieces!.filter(({ kind }) => kind === 'inserted').map(at).join()).toContain('Nächstes Mal früher');
    expect(cellOf(edit('2022', '2023'))[0]!.pieces!.map(({ kind, text }) => [kind, text])).toEqual([
      ['inserted', '2022'],
      ['removed', '2023'],
    ]);
  });

  it('turns blocks round: one the proposal takes away stands in the note, one it brings is a point', () => {
    const [gone] = proposedPlaces(NOTE, [edit('Ende.\n', '')]);
    expect(gone).toMatchObject({ change: 'inserted' });
    expect(at(gone!.shown)).toBe('Ende.');
    const point = NOTE.indexOf('Ende.');
    const [came] = proposedPlaces(NOTE, [{ from: point, to: point, insert: 'Neu dazu.\n\n' }]);
    expect(came).toMatchObject({ change: 'removed', old: 'Neu dazu.' });
    expect(came!.shown.from).toBe(came!.shown.to);
  });

  it('keeps a proposal of blank lines visible', () => {
    expect(proposedPlaces(NOTE, [edit('\n\nEnde.', '\n\n\nEnde.')])).toHaveLength(1);
  });
});

describe('proposedUnits', () => {
  const units = (...edits: TextEdit[]) => proposedUnits(NOTE, edits).map((unit) => [unit.edits, unit.places.length]);

  it('parts what one call proposed in several places, neighbours too', () => {
    expect(units(edit('Unsere Reisen', 'Reisen'), edit('Zelt', 'Zelt und Plane'), edit('Karte', 'Karten'), edit('Ende', 'Schluss'))).toEqual([
      [[0], 1],
      [[1], 1],
      [[2], 1],
      [[3], 1],
    ]);
  });

  it('keeps two edits of one paragraph together, and the blocks of one edit', () => {
    expect(units(edit('Unsere Reisen', 'Reisen'), edit('nichts vergessen', 'alles behalten'))).toEqual([[[0, 1], 1]]);
    const point = NOTE.indexOf('Ende.');
    const [unit, ...more] = proposedUnits(NOTE, [{ from: point, to: point, insert: '## Vorgaben\n\n- Eins\n- Zwei\n\n' }]);
    expect(more).toEqual([]);
    expect(unit!.places.length).toBeGreaterThan(1);
  });

  it('a new column is one decision', () => {
    const rows = ['| Jahr | Reise | Bemerkung |', '| --- | --- | --- |', 'zwei Sonnentage. |', 'früher buchen. |'];
    const edits = rows.map((row, index) => {
      const end = NOTE.indexOf(row) + row.length;
      return { from: end, to: end, insert: index === 1 ? ' --- |' : ` Neu ${index} |` };
    });
    expect(units(...edits)).toEqual([[[0, 1, 2, 3], 1]]);
  });

  it('every edit is in exactly one unit, and all together make the proposed text', () => {
    const edits = [edit('Unsere', 'Alle'), edit('2022', '2023'), edit('Ende.', 'Schluss.')];
    expect(proposedUnits(NOTE, edits).flatMap((unit) => unit.edits)).toEqual([0, 1, 2]);
    expect(withEdits(NOTE, edits)).toContain('Schluss.');
  });
});

describe('a very large note', () => {
  it('keeps its proposals apart, first to last', () => {
    const lines = Array.from({ length: 9_000 }, (_, i) => `Absatz ${i} erzählt von Tag ${i}.`);
    const note = `${lines.join('\n\n')}\n`;
    const edits = [3, 4_000, 8_990].map((i): TextEdit => {
      const from = note.indexOf(`von Tag ${i}.`);
      return { from, to: from + 3, insert: 'über' };
    });
    expect(proposedUnits(note, edits).map((unit) => [unit.edits, unit.places.length])).toEqual([[[0], 1], [[1], 1], [[2], 1]]);
  });
});
