import { buildNoteIndex, resolveNoteTarget } from './wikilinks';

/** Note names with a dot, and names given with their extension. */
describe('resolveNoteTarget: names with a dot', () => {
  const index = buildNoteIndex(['f/Release 1.2.md', 'f/Dr. Mueller.md', 'daily/2026.12.22.md', 'x/Plan.md', 'y/z/Only.md']);

  it('finds a note whose name holds a dot by its name', () => {
    expect(resolveNoteTarget('Release 1.2', null, index)).toBe('f/Release 1.2.md');
    expect(resolveNoteTarget('dr. mueller', null, index)).toBe('f/Dr. Mueller.md');
    expect(resolveNoteTarget('2026.12.22', null, index)).toBe('daily/2026.12.22.md');
  });

  it('finds it by its path without the extension', () => {
    expect(resolveNoteTarget('f/Release 1.2', null, index)).toBe('f/Release 1.2.md');
  });

  it('finds a note by its file name wherever it lies', () => {
    expect(resolveNoteTarget('Only.md', null, index)).toBe('y/z/Only.md');
    expect(resolveNoteTarget('Only.markdown', null, index)).toBeNull();
  });

  it('prefers the exact path, then the sibling, as for any other name', () => {
    const two = buildNoteIndex(['V 1.0.md', 'x/V 1.0.md', 'x/n.md']);
    expect(resolveNoteTarget('V 1.0.md', 'x/n.md', two)).toBe('V 1.0.md');
    expect(resolveNoteTarget('V 1.0', 'x/n.md', two)).toBe('x/V 1.0.md');
    expect(resolveNoteTarget('V 1.0', null, two)).toBe('V 1.0.md');
  });
});
