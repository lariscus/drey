import { describe, expect, it } from 'vitest';
import { isAbort, normalizeDoc } from './doc-reply';

describe('the reply helpers', () => {
  it('normalizeDoc strips an outer markdown fence, normalises line ends, ends in one newline', () => {
    expect(normalizeDoc('```markdown\n# T\r\n\r\nx\n```')).toBe('# T\n\nx\n');
    expect(normalizeDoc('# T\n\n\n')).toBe('# T\n');
  });

  it('isAbort is true for an abort or a timeout only', () => {
    expect(isAbort(Object.assign(new Error('x'), { name: 'AbortError' }))).toBe(true);
    expect(isAbort(Object.assign(new Error('x'), { name: 'TimeoutError' }))).toBe(true);
    expect(isAbort(new Error('x'))).toBe(false);
  });
});
