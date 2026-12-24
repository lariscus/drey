import { describe, expect, it } from 'vitest';
import { noteDiff, plainSectionNames, sectionsChanged } from './note-view';

const NOTE = ['# Runner event stream', '', '## Goal', 'The runner reports what happens.', '', '## Architecture', 'One stream.', 'Behind a token.', '', '## Out of scope', 'Replay.', ''].join('\n');

describe('noteDiff', () => {
  it('is null for the same text, line endings aside', () => {
    expect(noteDiff(NOTE, NOTE)).toBeNull();
    expect(noteDiff(NOTE, NOTE.replace(/\n/g, '\r\n'))).toBeNull();
  });

  it('is a unified diff whose hunk header names the section', () => {
    const after = NOTE.replace('Behind a token.', 'Behind a bearer token.\nLoopback only.');
    const diff = noteDiff(NOTE, after)!;

    expect(diff.sections).toEqual(['## Architecture']);
    expect(diff.text).toMatch(/^@@ -\d+,\d+ \+\d+,\d+ @@ ## Architecture$/m);
    expect(diff.text).toContain('-Behind a token.');
    expect(diff.text).toContain('+Behind a bearer token.');
    expect(diff.text).toContain('+Loopback only.');
    expect(diff.text).toContain(' One stream.');
  });

  it('names every touched section once, in order, one hunk per distant change', () => {
    const after = NOTE.replace('The runner reports what happens.', 'The runner reports what happens, live.').replace('Replay.', 'Replay and resume.');
    const diff = noteDiff(NOTE, after)!;

    expect(diff.sections).toEqual(['## Goal', '## Out of scope']);
    expect(diff.text.match(/^@@/gm)).toHaveLength(2);
  });

  it('handles a pure insertion, a pure deletion and a change before the first heading', () => {
    const added = noteDiff(NOTE, `${NOTE}\n## New\nx\n`)!;
    expect(added.sections).toEqual(['## Out of scope']);
    expect(added.text).toContain('+## New');

    const removed = noteDiff(NOTE, NOTE.replace('## Goal\nThe runner reports what happens.\n\n', ''))!;
    expect(removed.text).toContain('-## Goal');

    const intro = noteDiff('intro\n# T\nbody\n', 'intro changed\n# T\nbody\n')!;
    expect(intro.sections).toEqual(['(before the first heading)']);
  });

  it('keeps blank lines at the edge of a change aligned', () => {
    const diff = noteDiff('# A\n\nx\n\n', '# A\n\nx\n\ny\n\n')!;
    expect(diff.text).toContain('+y');
    expect(diff.text).not.toMatch(/^-[^-]/m);
  });
});

describe('the hunks, marks and section names of a diff', () => {
  const BEFORE = '# T\n\n## Goal\nTalk first.\n\n## Design\nOne stream.\n\n## Scope\nA\nB\nC\nD\nE\nF\n';

  it('counts the hunks the message carries', () => {
    expect(noteDiff(BEFORE, BEFORE)).toBeNull();
    const two = noteDiff(BEFORE, BEFORE.replace('Talk first.', 'Talk first, always.').replace('\nF\n', '\nF!\n'))!;
    expect(two.hunks).toBe(2);
    expect(two.text.match(/^@@ /gm)).toHaveLength(two.hunks);
  });

  it('marks a line changed in place by the characters that differ', () => {
    const diff = noteDiff(BEFORE, BEFORE.replace('One stream.', 'One stream, behind a token.'))!;
    expect(diff.marks).toEqual([{ fromLine: 7, toLine: 7, cols: { from: 10, to: 26 } }]);
  });

  it('marks added lines whole, and the line after a pure deletion', () => {
    const added = noteDiff(BEFORE, BEFORE.replace('One stream.\n', 'One stream.\nBehind a token.\nAnd more.\n'))!;
    expect(added.marks).toEqual([{ fromLine: 8, toLine: 9 }]);
    const removed = noteDiff(BEFORE, BEFORE.replace('Talk first.\n', ''))!;
    expect(removed.marks).toEqual([{ fromLine: 4, toLine: 4 }]);
  });

  it('names sections for a reader, and the note itself for the text before the first heading', () => {
    expect(plainSectionNames(['## Design', '### Deep', '(before the first heading)'])).toEqual(['Design', 'Deep', '']);
    expect(
      sectionsChanged([
        { before: BEFORE, after: BEFORE.replace('One stream.', 'x') },
        { before: BEFORE, after: BEFORE.replace('Talk first.', 'y') },
        { before: BEFORE, after: BEFORE.replace('One stream.', 'z') },
      ]),
    ).toEqual(['Design', 'Goal']);
  });
});
