import { describe, expect, it } from 'vitest';
import { readChatNoteFrontmatter } from './frontmatter';
import { parseChatNote } from './parse';

describe('a chat note and the fence', () => {
  it('reads no field from below an empty block, and keeps the turns after it', () => {
    const note = '---\n---\nkind: chat\n\n## User\nHi\n\n---\n';
    expect(readChatNoteFrontmatter(note).kind).toBeNull();
    expect(parseChatNote(note).turns).toHaveLength(1);
  });

  it('does not take a longer line for the closing one', () => {
    expect(readChatNoteFrontmatter('---\nkind: chat\n----\n').kind).toBeNull();
  });
});
