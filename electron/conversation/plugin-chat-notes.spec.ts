import { describe, expect, it } from 'vitest';
import type { ChatNoteStore } from '../../shared/conversation';
import { chatNotesFor } from './plugin-chat-notes';

/** Review of D-312: only the default responder's plugin reaches the chat notes from main. */
describe('the chat-note store a plugin gets', () => {
  const store = { id: 'chat-notes' } as unknown as ChatNoteStore;

  it("is the base's for the Assistant, the default responder's plugin", () => {
    expect(chatNotesFor('assistant', store)).toBe(store);
  });

  it('refuses every call of another plugin, reads too, naming the plugin', async () => {
    const other = chatNotesFor('tickets', store);
    expect(other).not.toBe(store);
    const calls = [
      other.list(),
      other.read('chats/a.md'),
      other.create({ text: 'x', provider: 'p' }),
      other.append('chats/a.md', {} as never),
      other.appendEditOutcome('chats/a.md', { path: 'a.md', applied: true }),
      other.truncateFrom('chats/a.md', 0),
      other.setTitle('chats/a.md', 'T'),
    ];
    for (const call of calls) {
      await expect(call).rejects.toThrow(/"tickets" has no chat notes/);
    }
  });
});
