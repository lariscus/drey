import { describe, expect, it } from 'vitest';
import { latestDocChat } from './doc-chat';

const chat = (path: string, updated: string | null) => ({ path, title: path, updated, note: 'v::a.md' });

describe('req-813: the chat the door and the bar open', () => {
  it('is the one changed last, and none without chats', () => {
    expect(latestDocChat([])).toBeNull();
    expect(latestDocChat([chat('a', '2026-12-09T10:00:00Z'), chat('b', '2026-12-10T10:00:00Z'), chat('c', null)])?.path).toBe('b');
  });
});
