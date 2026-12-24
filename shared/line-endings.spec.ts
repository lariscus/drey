import { describe, expect, it } from 'vitest';
import { keepEachLineEnding, keepLineEnding, lineEndingOf, toLf, withLineEnding } from './line-endings';

describe('line endings (req-50)', () => {
  it('reads the ending of the first line; LF without one', () => {
    expect(lineEndingOf('---\r\nid: 1\n')).toBe('\r\n');
    expect(lineEndingOf('---\nid: 1\r\n')).toBe('\n');
    expect(lineEndingOf('one line')).toBe('\n');
    expect(lineEndingOf('')).toBe('\n');
  });

  it('converts LF text to either ending and back', () => {
    expect(withLineEnding('a\nb\n', '\r\n')).toBe('a\r\nb\r\n');
    expect(withLineEnding('a\nb\n', '\n')).toBe('a\nb\n');
    expect(withLineEnding('a\r\nb\n', '\r\n')).toBe('a\r\nb\r\n');
    expect(toLf('a\r\nb\r\n')).toBe('a\nb\n');
  });

  it('keeps the file’s ending across an LF edit, and leaves a no-op byte for byte', () => {
    expect(keepLineEnding('a\r\nb\r\n', (lf) => `${lf}c\n`)).toBe('a\r\nb\r\nc\r\n');
    expect(keepLineEnding('a\nb\n', (lf) => `${lf}c\n`)).toBe('a\nb\nc\n');
    const mixed = 'a\r\nb\nc\r\n';
    expect(keepLineEnding(mixed, (lf) => lf)).toBe(mixed);
  });

  it('keeps every line’s own ending in a file that mixes both', () => {
    const mixed = 'a\r\nb\nc\r\nd\n';
    expect(keepEachLineEnding(mixed, (lf) => lf)).toBe(mixed);
    expect(keepEachLineEnding(mixed, (lf) => lf.replace('b', 'B'))).toBe('a\r\nB\nc\r\nd\n');
    expect(keepEachLineEnding(mixed, (lf) => lf.replace('a', 'A').replace('d', 'D'))).toBe('A\r\nb\nc\r\nD\n');
    expect(keepEachLineEnding(mixed, (lf) => lf.replace('b\n', 'b\nnew\n'))).toBe('a\r\nb\nnew\nc\r\nd\n');
    expect(keepEachLineEnding(mixed, (lf) => lf.replace('b\n', ''))).toBe('a\r\nc\r\nd\n');
    expect(keepEachLineEnding('a\r\nb', (lf) => `${lf}\nc`)).toBe('a\r\nb\r\nc');
    expect(keepEachLineEnding('one', () => 'one\ntwo')).toBe('one\ntwo');
  });

  it('keeps the lines between two edits theirs when the edits add and remove lines', () => {
    const mixed = 'a\r\nb\nc\r\nd\ne\r\nf\n';
    // One line more at the top, one line less at the bottom.
    expect(keepEachLineEnding(mixed, () => 'a\nnew\nb\nc\nd\nf\n')).toBe('a\r\nnew\r\nb\nc\r\nd\nf\n');
    expect(keepEachLineEnding(mixed, () => 'b\nc\nd\ne\nnew\nmore\nf\n')).toBe('b\nc\r\nd\ne\r\nnew\r\nmore\r\nf\n');
    expect(keepEachLineEnding(mixed, () => 'a\nB\nB2\nc\nd\nE\nE2\nf\n')).toBe('a\r\nB\nB2\nc\r\nd\nE\r\nE2\r\nf\n');
    expect(keepEachLineEnding('a\r\n\nb\r\n', () => '\nnew\nb\n\n')).toBe('\nnew\nb\r\n\r\n');
  });
});
