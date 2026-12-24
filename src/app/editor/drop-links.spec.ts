import { notePathTarget, parseVaultDrop, vaultFileLink } from './drop-links';

describe('drop-links (req-598)', () => {
  describe('parseVaultDrop', () => {
    it('splits doc keys, one per line, and keeps a legacy bare path', () => {
      expect(parseVaultDrop('v1::notes/a.md\r\nnotes/b.md\n\n')).toEqual([
        { vaultId: 'v1', path: 'notes/a.md' },
        { vaultId: undefined, path: 'notes/b.md' },
      ]);
    });

    it('is empty for an empty payload', () => {
      expect(parseVaultDrop('')).toEqual([]);
    });
  });

  describe('vaultFileLink', () => {
    it('makes a note a wikilink with the given target', () => {
      expect(vaultFileLink('notes/todo.md', 'x.md', () => '[[todo]]')).toEqual({ text: '[[todo]]', embed: false });
    });

    it('falls back to the path for a note, without .md, which is the only ending a link may leave out', () => {
      expect(vaultFileLink('notes/Plan.md', 'x.md').text).toBe('[[notes/Plan]]');
      expect(vaultFileLink('notes/Plan.markdown', 'x.md').text).toBe('[[notes/Plan.markdown]]');
      expect(notePathTarget('a.b/c 1.2.md')).toBe('a.b/c 1.2');
    });

    it('embeds an image and a PDF relative to the note', () => {
      expect(vaultFileLink('assets/logo.png', 'projects/foo.md')).toEqual({
        text: '![](../assets/logo.png)',
        embed: true,
      });
      expect(vaultFileLink('docs/spec v2.pdf', 'foo.md')).toEqual({
        text: '![spec v2.pdf](<docs/spec v2.pdf>)',
        embed: true,
      });
    });

    it('writes a path with # so that a click opens it', () => {
      expect(vaultFileLink('data/a#1.csv', 'foo.md').text).toBe('[a#1.csv](data/a%231.csv)');
      expect(vaultFileLink('data/a #1.csv', 'foo.md').text).toBe('[a #1.csv](<data/a %231.csv>)');
    });

    it('links any other file with its name as the label', () => {
      expect(vaultFileLink('data/list.csv', 'foo.md')).toEqual({ text: '[list.csv](data/list.csv)', embed: false });
      expect(vaultFileLink('docs/Plan [v2].xlsx', 'foo.md').text).toBe('[Plan \\[v2\\].xlsx](<docs/Plan [v2].xlsx>)');
    });
  });
});
