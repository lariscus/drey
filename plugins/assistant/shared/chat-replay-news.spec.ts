import { expect, it } from 'vitest';
import type { ChatNoteTurn } from './chat-note';
import { buildReplayMessages } from './chat-replay';

const turn = (role: ChatNoteTurn['role'], text: string, meta: ChatNoteTurn['meta'] = {}): ChatNoteTurn => ({ role, at: null, meta, text, attachments: [], tool: [], context: [], contextStatus: null, start: 0 });

it('says to a model that the app spoke, of which thing, and names none that was held back', async () => {
  const news = [{ ability: 'demo', id: '1', why: 'waits' as const }, { ability: 'demo', id: 'secret', why: 'broken' as const, closed: true as const }];
  const { messages } = await buildReplayMessages([turn('assistant', 'Ready.\n\nSomething here is broken.', { news }), turn('user', 'Which?'), turn('assistant', 'The first.')], async () => null as never);
  expect(messages.map(({ role }) => role)).toEqual(['user', 'assistant', 'user', 'assistant']);
  expect(messages[0]!.content).toContain('demo: 1 waits for the owner; something of demo is broken');
  expect(messages[1]!.content).toBe('Ready.\n\nSomething here is broken.');
  expect(JSON.stringify(messages)).not.toContain('secret');
});
