import { describe, expect, it } from 'vitest';
import { compileSearchPattern } from './search-pattern';

describe('compileSearchPattern', () => {
  it('compiles in Unicode mode, ignoring case unless asked to keep it', () => {
    const open = compileSearchPattern('\\p{L}+', {});
    expect(open.ok && [open.regex.flags, open.regex.test('ä')]).toEqual(['iu', true]);
    const exact = compileSearchPattern('A', { caseSensitive: true, global: true });
    expect(exact.ok && exact.regex.flags).toBe('gu');
  });

  it('says why a pattern is none', () => {
    expect(compileSearchPattern('a(', {})).toEqual({ ok: false, error: expect.stringContaining('Invalid') });
  });
});

describe('compileSearchPattern without the `u` flag', () => {
  it.each(['foo\\-bar', '\\#kauf', '\\"title\\"', 'TODO\\:', '100\\%', '[\\w-.]+', '{{date}}', 'a{'])('takes %s, which only Unicode mode refuses', (source) => {
    const read = compileSearchPattern(source, {});
    expect(read.ok && read.regex.flags).toBe('i');
  });

  it('keeps the flags asked for', () => {
    const read = compileSearchPattern('a\\-b', { caseSensitive: true, global: true });
    expect(read.ok && read.regex.flags).toBe('g');
  });
});
