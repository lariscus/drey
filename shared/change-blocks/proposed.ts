import { placesBetween } from './places';
import type { CellChange, ChangedPlace, TextEdit, WordPiece } from './types';
import { shortCellPieces, wordPieces } from './words';

/**
 * A proposed change of a note, read from the note's side: the places are those of the comparison
 * ({@link placesBetween}) with the proposed text as the one before. So every offset is one in the note as it stands,
 * and the words turn round: `inserted` is what the note has and the proposal takes away, `removed` what it brings.
 */

/** What is decided with one click: edits that show in the same place of the note, and those places. */
export interface ProposedUnit {
  /** Which of the edits, in their order. */
  readonly edits: readonly number[];
  /** In the order of the note; never none. */
  readonly places: readonly ChangedPlace[];
}

/** `text` with the edits made; they are in order and do not overlap. */
export function withEdits(text: string, edits: readonly TextEdit[]): string {
  let out = '';
  let at = 0;
  for (const { from, to, insert } of edits) {
    out += text.slice(at, from) + insert;
    at = to;
  }
  return out + text.slice(at);
}

/** Whether both change the same words; two that only touch, or go in at one point, do not. */
export const overlapping = (a: TextEdit, b: TextEdit): boolean => a.from < b.to && b.from < a.to;

/** Whether `edits` can be made in `text` as {@link withEdits} makes them. They may come from another process, so nothing is taken for granted. */
export function editsFit(text: string, edits: readonly TextEdit[]): boolean {
  let end = 0;
  return (
    Array.isArray(edits) &&
    edits.every(({ from, to, insert }) => {
      const fits = Number.isInteger(from) && Number.isInteger(to) && typeof insert === 'string' && from >= end && to >= from && to <= text.length;
      end = to;
      return fits;
    })
  );
}

/** The places of a proposal; never none, for one that only moves blank lines is still one to decide on. */
export function proposedPlaces(note: string, edits: readonly TextEdit[]): readonly ChangedPlace[] {
  const places = placesBetween(withEdits(note, edits), note).filter(({ quiet }) => !quiet);
  return places.length > 0 ? places.map((place) => fromTheNote(note, place)) : edits.map((edit, index) => asItIs(note, edit, index));
}

/**
 * The proposal in the parts that stand for themselves. Only what cannot be parted stays together: the edits of one
 * sentence that is drawn as a whole, the cells of a new column, the blocks one edit brings.
 */
export function proposedUnits(note: string, edits: readonly TextEdit[]): readonly ProposedUnit[] {
  const units: { edits: number[]; places: ChangedPlace[] }[] = edits.map((_, index) => ({ edits: [index], places: [] }));
  const unitOf = (index: number): { edits: number[]; places: ChangedPlace[] } => units.find((unit) => unit.edits.includes(index))!;
  for (const place of proposedPlaces(note, edits)) {
    const [first, ...more] = new Set(editsAt(place, edits).map(unitOf));
    if (first === undefined) {
      continue;
    }
    for (const other of more) {
      first.edits.push(...other.edits);
      first.places.push(...other.places);
      units.splice(units.indexOf(other), 1);
    }
    first.places.push(place);
  }
  return units.map((unit) => {
    const own = [...unit.edits].sort((a, b) => a - b);
    return { edits: own, places: unit.places.length > 0 ? unit.places : own.map((index) => asItIs(note, edits[index]!, index)) };
  });
}

/** The edits that show in `place`: those that touch what it changes, else the nearest one (a cut may stand a blank line off). */
function editsAt(place: ChangedPlace, edits: readonly TextEdit[]): number[] {
  const spans = place.undo.length > 0 ? place.undo : [place];
  const gap = (edit: TextEdit): number => Math.min(...spans.map((span) => Math.max(0, edit.from - span.to, span.from - edit.to)));
  const near = Math.min(...edits.map(gap));
  return edits.flatMap((edit, index) => (gap(edit) === near ? [index] : []));
}

function fromTheNote(note: string, place: ChangedPlace): ChangedPlace {
  const { table } = place;
  if (table?.type === 'row') {
    return { ...place, table: { ...table, cells: table.cells.map((cell) => (place.change === 'changed' ? turnedCell(cell) : cell)) } };
  }
  if (table !== null || place.change !== 'changed' || place.block === 'other') {
    return place;
  }
  const pieces = turned(wordPieces(note.slice(place.from, place.to), place.before, 0, place.block === 'code'), place.from);
  return { ...place, kind: pieces === null ? 'block' : 'words', pieces };
}

const turnedCell = (cell: CellChange): CellChange => ({
  ...cell,
  pieces: turned(wordPieces(cell.now, cell.before, 0) ?? shortCellPieces(cell.now, cell.before, 0), cell.from),
});

/** The pieces of "note to proposal" with the offsets of the note, which starts at `offset`: its words first, then the new ones. */
function turned(pieces: readonly WordPiece[] | null, offset: number): WordPiece[] | null {
  let at = offset;
  return (
    pieces?.map(({ kind, text }): WordPiece => {
      if (kind === 'inserted') {
        return { kind: 'removed', text, from: at, to: at };
      }
      const from = at;
      at += text.length;
      return { kind: kind === 'same' ? 'same' : 'inserted', text, from, to: at };
    }) ?? null
  );
}

/** An edit nobody would see in the comparison, drawn as the words it takes and brings. */
function asItIs(note: string, { from, to, insert }: TextEdit, index: number): ChangedPlace {
  const going: WordPiece = { kind: 'inserted', text: note.slice(from, to), from, to };
  const coming: WordPiece = { kind: 'removed', text: insert, from: to, to };
  const pieces = [going, coming].filter(({ text }) => text !== '');
  const span = { from, to };
  return { id: `edit-${index}`, kind: 'words', change: 'changed', ...span, before: insert, block: 'paragraph', quiet: false, shown: span, old: insert, oldFrom: from, pieces, table: null, undo: [{ ...span, insert }] };
}
