import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { tableWidth, toggleWideTable, wideTables } from './table-width';

const NOTE = ['---', 'updated: 2026-01-01', '---', '', '# Plan', '', '| A | B |', '| --- | --- |', '| 1 | 2 |', ''].join('\n');
const START = NOTE.indexOf('| A');

function pressed(doc = NOTE): EditorState {
  const state = EditorState.create({ doc, extensions: [wideTables] });
  return state.update({ effects: toggleWideTable.of(START) }).state;
}

const starts = (state: EditorState): number[] => [...state.field(wideTables)];

describe('wideTables', () => {
  it('a second press puts the table back', () => {
    expect(starts(pressed())).toEqual([START]);
    expect(starts(pressed().update({ effects: toggleWideTable.of(START) }).state)).toEqual([]);
  });

  it('follows the table when text is added above it, also directly before it', () => {
    const above = pressed().update({ changes: { from: 0, insert: 'x\n' } }).state;
    expect(starts(above)).toEqual([START + 2]);
    const before = pressed().update({ changes: { from: START, insert: 'y\n\n' } }).state;
    expect(starts(before)).toEqual([START + 3]);
  });

  it('stays through an edit of its first header cell', () => {
    const edited = pressed().update({ changes: { from: START + 1, to: START + 4, insert: ' Alpha ' } }).state;
    expect(starts(edited)).toEqual([START]);
  });

  it('stays through a reload that replaces the whole document', () => {
    const next = NOTE.replace('updated: 2026-01-01', 'updated: 2026-01-02T10:00:00');
    const state = pressed();
    const reloaded = state.update({ changes: { from: 0, to: state.doc.length, insert: next } }).state;
    expect(starts(reloaded)).toEqual([next.indexOf('| A')]);
  });

  it('is forgotten with its table', () => {
    const gone = pressed().update({ changes: { from: START - 1, to: NOTE.length, insert: '' } }).state;
    expect(starts(gone)).toEqual([]);
  });
});

describe('tableWidth', () => {
  const box = { left: 700, right: 1300 };
  const column = 648;
  const room = { left: 100, right: 1900 };

  it('has nothing to do when the table fits its column', () => {
    expect(tableWidth({ box, column, room, need: 600 })).toEqual({ state: 'fits', left: 0, right: 0 });
  });

  it('has nothing to do without room beside the column', () => {
    const narrow = { left: 690, right: 1310 };
    expect(tableWidth({ box, column, room: narrow, need: 900 }).state).toBe('noRoom');
  });

  it('grows to both sides alike, only as far as the content needs', () => {
    expect(tableWidth({ box, column, room, need: 1000 })).toEqual({ state: 'wide', left: 200, right: 200 });
  });

  it('takes all of the room for a table that needs more', () => {
    expect(tableWidth({ box, column, room, need: 5000 })).toEqual({ state: 'wide', left: 600, right: 600 });
  });

  it('uses the other side when one has less room', () => {
    const lane = { left: 100, right: 1340 };
    expect(tableWidth({ box, column, room: lane, need: 1000 })).toEqual({ state: 'wide', left: 360, right: 40 });
  });
});
