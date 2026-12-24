import { describe, expect, it } from 'vitest';
import { stripFrontmatter } from './pure';

describe('stripFrontmatter', () => {
  it('drops the leading frontmatter and the blank lines after it, in LF and CRLF (req-50)', () => {
    const lf = '---\ntitle: T\n---\n\n# Body\n';
    expect(stripFrontmatter(lf)).toBe('# Body\n');
    expect(stripFrontmatter(lf.replace(/\n/g, '\r\n'))).toBe('# Body\r\n');
  });

  it('leaves a text without frontmatter alone', () => {
    expect(stripFrontmatter('# Body\r\n---\r\n')).toBe('# Body\r\n---\r\n');
  });
});

describe('stripFrontmatter and the fence', () => {
  it('keeps the template between an empty block and a rule', () => {
    expect(stripFrontmatter('---\n---\nKept\n\n---\n')).toBe('Kept\n\n---\n');
  });
});
