import { describe, expect, it } from 'vitest';
import { patchChatFrontmatter } from './chat-note-frontmatter-patch';

describe('patchChatFrontmatter and the fence', () => {
  it('patches an empty block and leaves a rule further down where it is', () => {
    expect(patchChatFrontmatter('---\n', '---\n---\nKept\n\n---\n', { model: 'm' })).toBe('---\nmodel: m\n---\nKept\n\n---\n');
  });
});

describe('patchChatFrontmatter on an empty block', () => {
  it('leaves the note as it is when the patch puts nothing into it', () => {
    const note = '---\n---\nBody\n';
    expect(patchChatFrontmatter(note, note, {})).toBe(note);
    expect(patchChatFrontmatter(note, note, { session: null })).toBe(note);
  });
});
