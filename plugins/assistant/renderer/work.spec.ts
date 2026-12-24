import { describe, expect, it } from 'vitest';
import { docKeyOf, localToday, noteTitleOf, pathOfDocKey } from './work';

describe('what a chat is about', () => {
  it('reads a note\'s title and a doc key from their paths', () => {
    expect(noteTitleOf('a/b/Phone inbox.md')).toBe('Phone inbox');
    expect(docKeyOf('v1', 'a/b.md')).toBe('v1::a/b.md');
    expect(docKeyOf(null, 'a.md')).toBe('::a.md');
    expect(pathOfDocKey('v1::a/b.md')).toBe('a/b.md');
    expect(localToday(new Date(2026, 10, 5, 23, 59))).toBe('2026-11-05');
  });
});
