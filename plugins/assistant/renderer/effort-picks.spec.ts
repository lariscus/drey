import { describe, expect, it } from 'vitest';
import { EffortPicks } from './effort-picks';

describe('the effort level a chat waits to send', () => {
  it('waits for the chat it was picked in, a new one by its token', () => {
    const picks = new EffortPicks();
    picks.pick({ id: 'chats/a.md' }, 'high');
    picks.pick({ id: null, newChat: 't:1' }, 'low');
    expect(picks.waiting({ id: 'chats/a.md' })).toBe('high');
    expect(picks.waiting({ id: null, newChat: 't:1' })).toBe('low');
    expect(picks.waiting({ id: null, newChat: 't:2' })).toBeUndefined();
  });

  it('ends with the message that carried it, but not when another one was picked meanwhile', () => {
    const picks = new EffortPicks();
    const chat = { id: 'chats/a.md' };
    picks.pick(chat, 'high');
    picks.carried(chat, 'high');
    expect(picks.waiting(chat)).toBeUndefined();
    picks.pick(chat, 'low');
    picks.pick(chat, null);
    picks.carried(chat, 'low');
    expect(picks.waiting(chat)).toBeNull();
  });
});
