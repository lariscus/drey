import { describe, expect, it } from 'vitest';
import { reanchor, similarity } from './reanchor';
import { rangeOf, spanOf } from './text-positions';
import { buildThreads } from './threads';
import { isReviewSidecar, reviewSidecarPathFor } from './sidecar-path';
import type { MrsfComment } from './mrsf-types';

const NOTE = [
  '# Nutty-Express',
  '',
  'Mouse or arrow keys move the basket; space collects the nut. On a phone you tap the basket.',
  '',
  '## Sound',
  '',
  'Soft forest ambience and a click per hit.',
].join('\n');

describe('text positions', () => {
  it('counts columns in UTF-16 code units (MRSF §2)', () => {
    const text = '😀 foo bar';
    expect(spanOf(text, text.indexOf('foo'), text.indexOf('foo') + 3)).toEqual({
      line: 1,
      end_line: 1,
      start_column: 3,
      end_column: 6,
    });
  });

  it('maps line fields back to offsets and clamps columns', () => {
    const from = NOTE.indexOf('space');
    const span = spanOf(NOTE, from, from + 22);
    expect(span.line).toBe(3);
    expect(rangeOf(NOTE, span)).toEqual({ from, to: from + 22 });
    expect(rangeOf(NOTE, { line: 3, start_column: 0, end_column: 999 })?.to).toBe(NOTE.indexOf('\n', from));
    expect(rangeOf(NOTE, { line: 40 })).toBeNull();
  });
});

describe('reanchor (MRSF §7.4)', () => {
  const anchor = { selected_text: 'space collects the nut', line: 3, start_column: 37, end_column: 59 };

  it('finds the exact text where it is', () => {
    const at = NOTE.indexOf('space');
    expect(reanchor(NOTE, anchor)).toEqual({ status: 'exact', from: at, to: at + 22 });
  });

  it('follows the text when lines were inserted above it', () => {
    const moved = `Intro line.\n\n${NOTE}`;
    const at = moved.indexOf('space');
    expect(reanchor(moved, anchor)).toEqual({ status: 'exact', from: at, to: at + 22 });
  });

  it('picks the occurrence nearest the old place', () => {
    const twice = `space collects the nut\n${NOTE}`;
    expect(reanchor(twice, anchor).from).toBe(twice.lastIndexOf('space collects the nut'));
  });

  it('keeps the old place when the text there was edited but is plausibly the same', () => {
    const edited = NOTE.replace('space collects the nut', 'space collects a nut');
    const result = reanchor(edited, anchor);
    expect(result.status).toBe('line');
    expect(edited.slice(result.from, result.to)).toContain('collects');
  });

  it('finds an edited passage that also moved, fuzzily', () => {
    const edited = `New first paragraph.\n\n\n${NOTE.replace('space collects the nut', 'space collecs the nut')}`;
    const result = reanchor(edited, anchor);
    expect(result.status).toBe('fuzzy');
    expect(edited.slice(result.from, result.to)).toMatch(/^space collecs the nut/);
  });

  it('detaches a comment whose text is gone — never drops it', () => {
    const gone = NOTE.replace('Mouse or arrow keys move the basket; space collects the nut. ', '');
    expect(reanchor(gone, { ...anchor, line: 30 })).toEqual({ status: 'detached' });
  });

  it('places a line-only comment on its line and a note-level one nowhere', () => {
    expect(reanchor(NOTE, { line: 5 })).toEqual({ status: 'line', from: NOTE.indexOf('## Sound'), to: NOTE.indexOf('## Sound') + 8 });
    expect(reanchor(NOTE, {})).toEqual({ status: 'document' });
  });

  it('scores similarity case- and space-insensitively', () => {
    expect(similarity('Space  collects', 'space collects')).toBe(1);
    expect(similarity('abc', 'xyz')).toBe(0);
  });
});

describe('threads', () => {
  const c = (id: string, reply_to?: string, resolved = false): MrsfComment => ({
    id,
    author: 'A',
    timestamp: 't',
    text: id,
    resolved,
    ...(reply_to === undefined ? {} : { reply_to }),
  });

  it('groups replies under their root, deep replies flattened, orphans as roots', () => {
    const threads = buildThreads([c('a'), c('b', 'a'), c('x', 'missing'), c('d', 'b')]);
    expect(threads.map((t) => [t.root.id, t.replies.map((r) => r.id), t.orphanedReply])).toEqual([
      ['a', ['b', 'd'], false],
      ['x', [], true],
    ]);
  });

  it('survives a reply cycle', () => {
    expect(buildThreads([c('a', 'b'), c('b', 'a')]).length).toBeLessThanOrEqual(2);
  });
});

describe('sidecar path', () => {
  it('appends .review.yaml to the full file name and recognises both forms', () => {
    expect(reviewSidecarPathFor('notes/plan.md')).toBe('notes/plan.md.review.yaml');
    expect(isReviewSidecar('notes/plan.md.review.yaml')).toBe(true);
    expect(isReviewSidecar('notes/plan.MD.review.json')).toBe(true);
    expect(isReviewSidecar('notes/plan.txt.review.yaml')).toBe(true);
    expect(isReviewSidecar('notes/plan.md.review-orphan.yaml')).toBe(false);
    expect(isReviewSidecar('notes/preview.yaml')).toBe(false);
  });
});
