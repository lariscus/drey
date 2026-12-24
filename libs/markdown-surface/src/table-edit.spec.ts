import { applyTableEdit, cellOffset, splitRow, tableAt, tableOpAllowed } from './table-edit';

const TABLE = ['| Phase | Folder |', '| --- | :---: |', '| Inbox | 10-inbox |', '| Done | 80-done |'].join('\n');
const DOC = `Intro\n\n${TABLE}\n\nAfter`;
const at = (needle: string): number => DOC.indexOf(needle) + 1;
const apply = (needle: string, op: Parameters<typeof applyTableEdit>[2]): string | null => {
  const edit = applyTableEdit(DOC, at(needle), op);
  return edit === null ? null : DOC.slice(0, edit.from) + edit.insert + DOC.slice(edit.to);
};

describe('splitRow', () => {
  it('drops the outer pipes and trims the cells', () => {
    expect(splitRow('| a |  b |')).toEqual(['a', 'b']);
    expect(splitRow('a | b')).toEqual(['a', 'b']);
  });

  it('keeps an escaped pipe inside its cell', () => {
    expect(splitRow('| a \\| b | c |')).toEqual(['a \\| b', 'c']);
  });
});

describe('tableAt', () => {
  it('finds the row and column of the caret', () => {
    const table = tableAt(DOC, at('10-inbox'));
    expect(table?.row).toBe(2);
    expect(table?.col).toBe(1);
    expect(table?.rows.length).toBe(4);
  });

  it('is null outside a table and on pipe lines without a delimiter row', () => {
    expect(tableAt(DOC, at('Intro'))).toBeNull();
    expect(tableAt('a | b\nc | d', 1)).toBeNull();
  });
});

describe('applyTableEdit', () => {
  it('inserts an empty row above and below the caret row', () => {
    expect(apply('Inbox', 'rowAbove')).toContain('| Folder |\n| --- | :---: |\n|  |  |\n| Inbox |');
    expect(apply('Inbox', 'rowBelow')).toContain('| Inbox | 10-inbox |\n|  |  |\n| Done |');
  });

  it('puts a row inserted below the header under the delimiter row', () => {
    expect(apply('Phase', 'rowBelow')).toContain('| --- | :---: |\n|  |  |\n| Inbox |');
  });

  it('inserts a column left and right, with a delimiter cell', () => {
    expect(apply('10-inbox', 'colLeft')).toContain('| Phase |  | Folder |\n| --- | --- | :---: |');
    expect(apply('10-inbox', 'colRight')).toContain('| Inbox | 10-inbox |  |');
  });

  it('deletes the caret row and column', () => {
    expect(apply('Done', 'deleteRow')).not.toContain('Done');
    const noFolder = apply('Folder', 'deleteCol');
    expect(noFolder).toContain('| Phase |\n| --- |\n| Inbox |\n| Done |');
  });

  it('deletes the whole table with its newline', () => {
    expect(apply('Inbox', 'deleteTable')).toBe('Intro\n\n\nAfter');
  });

  it('refuses a row above the header, deleting the header and the last column', () => {
    expect(apply('Phase', 'rowAbove')).toBeNull();
    expect(apply('Phase', 'deleteRow')).toBeNull();
    const single = tableAt('| a |\n| - |\n| b |', 1)!;
    expect(tableOpAllowed(single, 'deleteCol')).toBe(false);
  });

  it('places the caret in the new row', () => {
    const edit = applyTableEdit(DOC, at('Inbox'), 'rowBelow')!;
    const next = DOC.slice(0, edit.from) + edit.insert + DOC.slice(edit.to);
    expect(next.slice(edit.selFrom - 2, edit.selFrom + 3)).toBe('|  | ');
  });

  it('numbers a row it inserts in an id column; the ids there stay, and typing starts after the new one (req-597)', () => {
    const doc = ['| ID | Task |', '| --- | --- |', '| 1 | a |', '| 3 | b |'].join('\n');
    const insert = (needle: string, op: 'rowAbove' | 'rowBelow'): string => {
      const edit = applyTableEdit(doc, doc.indexOf(needle) + 1, op)!;
      const next = doc.slice(0, edit.from) + edit.insert + doc.slice(edit.to);
      if (op === 'rowAbove') {
        // Just inside the Task cell, after the row's new id.
        expect(next.slice(edit.selFrom - 6, edit.selFrom)).toBe('| 4 | ');
      }
      return next;
    };
    expect(insert('| 3 |', 'rowAbove')).toBe('| ID | Task |\n| --- | --- |\n| 1 | a |\n| 4 |  |\n| 3 | b |');
    expect(insert('| ID |', 'rowBelow')).toBe('| ID | Task |\n| --- | --- |\n| 4 |  |\n| 1 | a |\n| 3 | b |');
  });
});

describe('cellOffset', () => {
  it('maps a column back to the start of its cell', () => {
    const line = '| a | b \\| c | d |';
    expect(line.slice(cellOffset(line, 0))).toBe(' a | b \\| c | d |');
    expect(line.slice(cellOffset(line, 2))).toBe(' d |');
    expect(tableAt(`${line}\n| - | - | - |`, cellOffset(line, 2))?.col).toBe(2);
  });
});
