import { caretBehindLeadingTable } from './leading-table';

const TABLE = '| a | b |\n| - | - |\n| 1 | 2 |';

describe('caretBehindLeadingTable (D-331)', () => {
  it('is the line behind a table that starts the note', () => {
    expect(caretBehindLeadingTable(`${TABLE}\n\nText.\n`)).toBe(TABLE.length + 1);
    expect(caretBehindLeadingTable(`${TABLE}\n`)).toBe(TABLE.length + 1);
  });

  it('looks past frontmatter and blank lines', () => {
    for (const lead of ['---\ntitle: T\n---\n', '---\ntitle: T\n---\n\n', '\n  \n']) {
      expect(caretBehindLeadingTable(`${lead}${TABLE}\nText.\n`)).toBe(lead.length + TABLE.length + 1);
    }
  });

  it('a line glued to the table is behind it', () => {
    expect(caretBehindLeadingTable(`${TABLE}\nglued text\n`)).toBe(TABLE.length + 1);
  });

  it('is null when the table is not the first block', () => {
    expect(caretBehindLeadingTable(`# Title\n\n${TABLE}\n`)).toBeNull();
    expect(caretBehindLeadingTable(`Text\n\n${TABLE}\n`)).toBeNull();
    expect(caretBehindLeadingTable('```\n| a |\n| - |\n```\n')).toBeNull();
    expect(caretBehindLeadingTable('> | a |\n> | - |\n')).toBeNull();
    expect(caretBehindLeadingTable('')).toBeNull();
  });

  it('is null when the table ends the file without a newline: nothing is behind it', () => {
    expect(caretBehindLeadingTable(TABLE)).toBeNull();
  });
});
