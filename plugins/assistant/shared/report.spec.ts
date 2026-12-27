import { describe, expect, it } from 'vitest';
import { folderOf, LONG_ANSWER_CHARS, looksLikeReport, nameOf, pathIn, reportName } from './report';

const long = (headings: number, extra = ''): string => `${Array.from({ length: headings }, (_, i) => `## Part ${i}\n\nText.\n`).join('\n')}${extra}${'x'.repeat(LONG_ANSWER_CHARS)}`;

describe('an answer worth a note', () => {
  it('is long, has headings, and its turn left no note', () => {
    expect(looksLikeReport({ text: long(3), tool: [] })).toBe(true);
    expect(looksLikeReport({ text: long(3), tool: [{ kind: 'call', id: 'a', name: 'web_search', arguments: {} }] })).toBe(true);
    expect(looksLikeReport({ text: long(2), tool: [] })).toBe(false);
    expect(looksLikeReport({ text: long(2, '```sh\n# a\n# b\n```\n'), tool: [] })).toBe(false);
    expect(looksLikeReport({ text: '## a\n\n## b\n\n## c', tool: [] })).toBe(false);
    expect(looksLikeReport({ text: long(3), tool: [{ kind: 'call', id: 'a', name: 'vault_write', arguments: {} }] })).toBe(false);
  });

  it('gets its name from the first heading, as a file can have it', () => {
    expect(reportName('Intro.\n\n## CI/CD: *what* [[a|now]]?', 'Report')).toBe('CI CD what now');
    expect(reportName('Just words.', 'Report')).toBe('Just words');
    expect(reportName('---', 'Report')).toBe('Report');
    expect(reportName(`# ${'word '.repeat(40)}`, 'Report').length).toBeLessThanOrEqual(80);
  });

  it('takes a path apart and puts it together', () => {
    expect([folderOf('a/b/c.md'), nameOf('a/b/c.md'), folderOf('c.md')]).toEqual(['a/b', 'c', '']);
    expect([pathIn('a', ' c.md '), pathIn('', 'c')]).toEqual(['a/c.md', 'c.md']);
  });
});
