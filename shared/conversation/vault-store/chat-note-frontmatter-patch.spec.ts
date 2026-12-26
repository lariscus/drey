import { describe, expect, it } from 'vitest';
import { readChatNoteFrontmatter } from '../chat-note';
import { patchChatFrontmatter } from './chat-note-frontmatter-patch';

describe('patchChatFrontmatter and the fence', () => {
  it('patches an empty block and leaves a rule further down where it is', () => {
    expect(patchChatFrontmatter('---\n', '---\n---\nKept\n\n---\n', { model: 'm' })).toBe('---\nmodel: m\n---\nKept\n\n---\n');
  });
});

describe('the effort level of a chat', () => {
  it('is written, changed and taken away, and the rest of the block stays', () => {
    const note = '---\nkind: chat # mine\n---\nBody\n';
    const low = patchChatFrontmatter(note, note, { effort: 'low' });
    expect(low).toBe('---\nkind: chat # mine\neffort: low\n---\nBody\n');
    const high = patchChatFrontmatter(low, low, { effort: 'high' });
    expect(readChatNoteFrontmatter(high).effort).toBe('high');
    expect(patchChatFrontmatter(high, high, { effort: null })).toBe(note);
    expect(readChatNoteFrontmatter(note)).not.toHaveProperty('effort');
  });
});

describe('patchChatFrontmatter on an empty block', () => {
  it('leaves the note as it is when the patch puts nothing into it', () => {
    const note = '---\n---\nBody\n';
    expect(patchChatFrontmatter(note, note, {})).toBe(note);
    expect(patchChatFrontmatter(note, note, { session: null })).toBe(note);
  });
});
