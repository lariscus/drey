import { parseDocument } from 'yaml';
import { describe, expect, it } from 'vitest';
import { frontmatterProblem, unreadableHeader, valuesAsWritten } from './frontmatter-problem';

describe('the problem of a header', () => {
  it('is none where the header reads or there is none', () => {
    for (const text of ['', 'Text.\n', '---\n---\n', '---\ntitle: a\n---\nText\n', '\uFEFF---\r\ntitle: a\r\n---\r\n', '---\na: &x 1\nb: *x\n---\n', '--- a rule\n']) {
      expect(frontmatterProblem(text), text).toBeNull();
    }
  });

  it('names the line of the file, LF and CRLF alike', () => {
    for (const [text, line] of [
      ['---\na: 1\ntitle: Ben: x\n---\n', 3],
      ['---\r\na: 1\r\nb: 2\r\na: 3\r\n---\r\n', 4],
      ['---\na: 1\nb: [*no]\n---\n', 3],
      ['---\n- a\n---\n', 2],
      ['---\ntitle: a\n', 1],
    ] as const) {
      expect(frontmatterProblem(text)?.line, text).toBe(line);
    }
    expect(unreadableHeader('crew/a.md', '---\ntitle: a: b\n---\n')).toBe('crew/a.md cannot be read: line 2 (Nested mappings are not allowed in compact mappings). Nothing was changed. Fix the file first.');
  });
});

describe('the values as written', () => {
  it('keep a number as its text, and with all a true too', () => {
    const doc = parseDocument('a: 1.10\nb: [0010, x, true]\nc: false\nd:\ne: "3"\n');
    expect(valuesAsWritten(doc)).toEqual({ a: '1.10', b: ['0010', 'x', 'true'], c: 'false', d: null, e: '3' });
    expect(valuesAsWritten(doc, 'numbers')).toEqual({ a: '1.10', b: ['0010', 'x', true], c: false, d: null, e: '3' });
    expect((doc.toJS() as { a: number }).a).toBe(1.1);
  });
});
