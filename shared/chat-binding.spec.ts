import { describe, expect, it } from 'vitest';
import { chatBindingKey, rebindChatNote } from './chat-binding';

describe('rebindChatNote (req-812)', () => {
  const from = chatBindingKey('v1', 'concepts/chestnut.md');
  const to = chatBindingKey('v1', 'concepts/moon-garden.md');

  it('binds a chat note on the old path to the new one, every other byte kept', () => {
    const text = '---\r\nkind: chat\r\nnote: "v1::concepts/chestnut.md"\r\ntitle: "Ideas"\r\n---\r\n## User\r\nHi\r\n';
    expect(rebindChatNote(text, from, to)).toBe('---\r\nkind: chat\r\nnote: "v1::concepts/moon-garden.md"\r\ntitle: "Ideas"\r\n---\r\n## User\r\nHi\r\n');
  });

  it('reads a single-quoted and a plain value too', () => {
    expect(rebindChatNote("---\nnote: 'v1::concepts/chestnut.md'\n---\n", from, to)).toBe('---\nnote: "v1::concepts/moon-garden.md"\n---\n');
    expect(rebindChatNote('---\nnote: v1::concepts/chestnut.md\n---\n', from, to)).toBe('---\nnote: "v1::concepts/moon-garden.md"\n---\n');
  });

  it('leaves a chat bound elsewhere, one without a note line and a body line alone', () => {
    expect(rebindChatNote('---\nnote: "v1::concepts/other.md"\n---\n', from, to)).toBeNull();
    expect(rebindChatNote('---\nkind: chat\n---\nnote: "v1::concepts/chestnut.md"\n', from, to)).toBeNull();
    expect(rebindChatNote('no frontmatter', from, to)).toBeNull();
  });
});

describe('rebindChatNote and the fence', () => {
  it('takes blanks after the closing line, and no body line after an empty block', () => {
    expect(rebindChatNote('---\nnote: v1::concepts/chestnut.md\n--- \n', chatBindingKey('v1', 'concepts/chestnut.md'), chatBindingKey('v1', 'concepts/moon-garden.md'))).toBe('---\nnote: "v1::concepts/moon-garden.md"\n--- \n');
    expect(rebindChatNote('---\n---\nnote: v1::concepts/chestnut.md\n\n---\n', chatBindingKey('v1', 'concepts/chestnut.md'), chatBindingKey('v1', 'concepts/moon-garden.md'))).toBeNull();
  });
});
