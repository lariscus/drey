import { ChangeSet, MapMode, StateEffect, StateField, type Transaction } from '@codemirror/state';

/**
 * Tables shown wider than the text column: which ones (editor state, never the
 * note or a setting) and how wide such a table stands. The DOM half is
 * `table-width-view.ts`.
 */

/** Shows the table starting at this offset wider, or puts it back. */
export const toggleWideTable = StateEffect.define<number>();

/** The start offsets (header line) of the tables shown wider, carried through every change. */
export const wideTables = StateField.define<ReadonlySet<number>>({
  create: () => new Set(),
  update(value, tr) {
    let next = tr.docChanged && value.size > 0 ? mapStarts(value, tr) : value;
    for (const effect of tr.effects) {
      if (effect.is(toggleWideTable)) {
        const toggled = new Set(next);
        if (!toggled.delete(effect.value)) {
          toggled.add(effect.value);
        }
        next = toggled;
      }
    }
    return next;
  },
});

/**
 * Each change narrowed to what really differs before the positions are mapped:
 * a reload after a save replaces the whole document, and most of it is the same.
 */
export function narrowedChanges(tr: Transaction): ChangeSet {
  const narrowed: { from: number; to: number; insert: string }[] = [];
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    const before = tr.startState.doc.sliceString(from, to);
    const after = inserted.toString();
    const shortest = Math.min(before.length, after.length);
    let head = 0;
    while (head < shortest && before[head] === after[head]) {
      head++;
    }
    let tail = 0;
    while (tail < shortest - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) {
      tail++;
    }
    narrowed.push({ from: from + head, to: to - tail, insert: after.slice(head, after.length - tail) });
  });
  return ChangeSet.of(narrowed, tr.startState.doc.length);
}

function mapStarts(starts: ReadonlySet<number>, tr: Transaction): ReadonlySet<number> {
  const changes = narrowedChanges(tr);
  const mapped = new Set<number>();
  for (const start of starts) {
    const at = changes.mapPos(start, 1, MapMode.TrackDel);
    if (at !== null) {
      mapped.add(tr.newDoc.lineAt(at).from);
    }
  }
  return mapped;
}

/** Horizontal edges in one coordinate system (viewport pixels). */
export interface Span {
  readonly left: number;
  readonly right: number;
}

export interface TableRoom {
  /** The table's box as the text column gives it. */
  readonly box: Span;
  /** The width of the text column, its own padding included. */
  readonly column: number;
  /** What the editor has room for: inside gutter, scrollbar, comments lane and margin. */
  readonly room: Span;
  /** The width the table takes when no cell wraps. */
  readonly need: number;
}

export interface TableWidth {
  /** `fits` and `noRoom`: there is nothing to widen. */
  readonly state: 'wide' | 'fits' | 'noRoom';
  /** How far the box reaches beyond the column, when pressed. */
  readonly left: number;
  readonly right: number;
}

/** Centred on the column, as wide as the content needs and the room allows; a short side gives to the other. */
export function tableWidth({ box, column, room, need }: TableRoom): TableWidth {
  const none = { left: 0, right: 0 };
  if (need <= box.right - box.left + 0.5) {
    return { state: 'fits', ...none };
  }
  const available = room.right - room.left;
  if (available <= column + 1) {
    return { state: 'noRoom', ...none };
  }
  const width = Math.min(need, available);
  const centred = (box.left + box.right - width) / 2;
  const left = Math.max(room.left, Math.min(centred, room.right - width));
  return { state: 'wide', left: Math.max(0, box.left - left), right: Math.max(0, left + width - box.right) };
}
