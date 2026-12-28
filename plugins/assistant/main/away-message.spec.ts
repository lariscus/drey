import { describe, expect, it } from 'vitest';
import type { ChatNoteTurn } from '../shared/chat-note.js';
import { foundAt } from './away-message';

const at = '2026-12-28T10:00:00Z';
const said = (role: 'user' | 'assistant', text: string, when = at): ChatNoteTurn => ({ role, text, at: when, attachments: [], meta: {} }) as unknown as ChatNoteTurn;
const place = { chat: 'a.md', at, turn: 0 };

describe('foundAt', () => {
  it('does not take another message of the same second for his', () => {
    expect(foundAt([said('user', 'From the desk'), said('assistant', 'Yes')], place, 'From the phone')).toBe('gone');
    expect(foundAt([said('user', 'From the desk'), said('assistant', 'Yes'), said('user', 'From the phone')], place, 'From the phone')).toBe('open');
  });

  it('knows his message by its words, whatever the note made of its marks', () => {
    expect(foundAt([said('user', 'Which one?\n\n\\## You \nHello'), said('assistant', 'Yes')], place, '## You\r\nHello')).toBe('answered');
  });
});
