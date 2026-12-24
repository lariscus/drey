import { describe, expect, it } from 'vitest';
import { ConversationChatsService, type ConversationChatsBackend } from './conversation-chats.service';

/** req-945 (ADR-0133): the window reads the base's chat notes through one service. */
describe('ConversationChatsService (req-945)', () => {
  function service(annotate: ConversationChatsBackend['conversationChatsAnnotations']) {
    const calls: unknown[] = [];
    const value = new ConversationChatsService();
    value.useBackend({
      conversationChatsList: async () => (calls.push('list'), []),
      conversationChatsRead: async (id) => (calls.push(['read', id]), { id } as never),
      conversationChatsTruncate: async (id, turnIndex, shown) => (calls.push(['truncate', id, turnIndex, shown]), 'moved'),
      conversationChatsAnnotations: annotate,
    });
    return { value, calls };
  }

  it('lists, reads and truncates through main', async () => {
    const { value, calls } = service(async () => null);
    await value.list();
    await value.read('chats/a.md');
    // D-313: the words of every turn shown from there ride along, and what main did comes back.
    expect(await value.truncate('chats/a.md', 1, ['Why?'])).toBe('moved');
    expect(calls).toEqual(['list', ['read', 'chats/a.md'], ['truncate', 'chats/a.md', 1, ['Why?']]]);
  });

  it('reads the annotations again, and a failure is none', async () => {
    expect(await service(async () => ({ manifests: { a: 'forged' } }) as never).value.annotations('assistant', 'chats/a.md')).toBeNull();
    expect(await service(() => Promise.reject(new Error('gone'))).value.annotations('assistant', 'chats/a.md')).toBeNull();
  });
});
