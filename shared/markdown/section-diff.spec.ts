import { describe, expect, it } from 'vitest';
import { noteHeadings, splitNoteSections } from './note-sections';
import { diffNoteSections } from './section-diff';

const NOTE = '# Title\n\nIntro.\n\n## Goal\n\nA goal.\n\n## Architecture\n\nBoxes.\n\n### Detail\n\nMore.\n';

const changes = (content: string, snapshot: string | null): Record<string, string> =>
  Object.fromEntries(diffNoteSections(content, snapshot).sections.map((s) => [s.title, s.change]));

describe('splitNoteSections', () => {
  it('splits at level 2 and 3 headings; the title and the intro are the preamble', () => {
    const split = splitNoteSections(NOTE);
    expect(split.preamble).toBe('# Title\n\nIntro.');
    expect(split.sections.map((s) => [s.title, s.level, s.line])).toEqual([
      ['Goal', 2, 5],
      ['Architecture', 2, 9],
      ['Detail', 3, 13],
    ]);
    expect(split.sections[1]!.text).toBe('## Architecture\n\nBoxes.');
  });

  it('keeps level 4 headings and fenced heading lines inside their section', () => {
    const split = splitNoteSections('## A\n\n#### deep\n\n```md\n## not a heading\n```\n');
    expect(split.sections).toHaveLength(1);
    expect(split.sections[0]!.text).toContain('#### deep');
    expect(split.sections[0]!.text).toContain('## not a heading');
  });

  it('skips frontmatter and puts it in the preamble', () => {
    const split = splitNoteSections('---\n# yaml comment\ntags: x\n---\n## A\ntext\n');
    expect(split.preamble).toBe('---\n# yaml comment\ntags: x\n---');
    expect(split.sections.map((s) => s.title)).toEqual(['A']);
  });

  it('a note without headings is only a preamble', () => {
    const split = splitNoteSections('just prose\nmore\n');
    expect(split.sections).toEqual([]);
    expect(split.preamble).toBe('just prose\nmore');
  });

  it('puts the text under a later level-1 heading into the preamble, not into the section before it', () => {
    const split = splitNoteSections('## A\none\n# Other\ntwo\n## B\nthree\n');
    expect(split.sections.map((s) => s.text)).toEqual(['## A\none', '## B\nthree']);
    expect(split.preamble).toBe('# Other\ntwo');
  });

  it('numbers the occurrences of a repeated heading', () => {
    const split = splitNoteSections('## Notes\na\n## Other\n## Notes\nb\n');
    expect(split.sections.filter((s) => s.title === 'Notes').map((s) => s.occurrence)).toEqual([0, 1]);
    expect(new Set(split.sections.map((s) => s.key)).size).toBe(3);
  });

  it('reads CRLF and LF alike', () => {
    expect(splitNoteSections(NOTE.replace(/\n/g, '\r\n'))).toEqual(splitNoteSections(NOTE));
  });
});

describe('diffNoteSections', () => {
  it('reports nothing for an identical note, also across line endings', () => {
    const diff = diffNoteSections(NOTE.replace(/\n/g, '\r\n'), NOTE);
    expect(diff.changedCount).toBe(0);
    expect(diff.preamble.change).toBe('unchanged');
  });

  it('marks changed, new and removed sections; a rename is removed + new', () => {
    const snapshot = '## Goal\nold\n## Gone\nx\n## Old name\ny\n## Same\nz\n';
    const now = '## Goal\nnew\n## Fresh\nx\n## New name\ny\n## Same\nz\n';
    expect(changes(now, snapshot)).toEqual({
      Goal: 'changed',
      Fresh: 'new',
      'New name': 'new',
      Same: 'unchanged',
      Gone: 'removed',
      'Old name': 'removed',
    });
    expect(diffNoteSections(now, snapshot).changedCount).toBe(5);
  });

  it('lists the removed sections after the note\'s own, in snapshot order', () => {
    const diff = diffNoteSections('## B\nb\n', '## A\na\n## B\nb\n## C\nc\n');
    expect(diff.sections.map((s) => `${s.title}:${s.change}`)).toEqual(['B:unchanged', 'A:removed', 'C:removed']);
    expect(diff.sections[1]).toMatchObject({ line: null, appliedLine: 1, after: null, before: '## A\na' });
  });

  it('a changed ### does not mark its ##', () => {
    const snapshot = '## Arch\nx\n### Detail\nold\n';
    expect(changes('## Arch\nx\n### Detail\nnew\n', snapshot)).toEqual({ Arch: 'unchanged', Detail: 'changed' });
  });

  it('a level change of the same heading reads as changed', () => {
    expect(changes('### Goal\nx\n', '## Goal\nx\n')).toEqual({ Goal: 'changed' });
  });

  it('matches duplicate headings by occurrence', () => {
    const snapshot = '## Notes\na\n## Notes\nb\n';
    expect(diffNoteSections('## Notes\na\n## Notes\nB\n', snapshot).sections.map((s) => s.change)).toEqual(['unchanged', 'changed']);
    expect(diffNoteSections('## Notes\na\n', snapshot).sections.map((s) => s.change)).toEqual(['unchanged', 'removed']);
  });

  it('a note never applied is all new', () => {
    const diff = diffNoteSections(NOTE, null);
    expect(diff.sections.every((s) => s.change === 'new')).toBe(true);
    expect(diff.preamble.change).toBe('new');
    expect(diff.changedCount).toBe(4);
  });

  it('a note without headings changes through its preamble', () => {
    const diff = diffNoteSections('prose two\n', 'prose one\n');
    expect(diff.sections).toEqual([]);
    expect(diff.preamble).toMatchObject({ change: 'changed', before: 'prose one', after: 'prose two' });
    expect(diff.changedCount).toBe(1);
  });

  it('ignores trailing blank lines between sections', () => {
    expect(diffNoteSections('## A\nx\n\n\n## B\ny\n', '## A\nx\n## B\ny\n').changedCount).toBe(0);
  });
});

describe('noteHeadings and the fence', () => {
  it('lists the headings after an empty block and of a note whose block is never closed', () => {
    expect(noteHeadings('---\n---\n## A\n\n---\n').map((h) => h.title)).toEqual(['A']);
    expect(noteHeadings('---\n\n## B\n').map((h) => h.title)).toEqual(['B']);
    expect(noteHeadings('---\na: 1\n--- \n## C\n').map((h) => h.line)).toEqual([4]);
  });
});
