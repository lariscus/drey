import { describe, expect, it } from 'vitest';
import type { AskRequest } from '../shared/ask.js';
import type { ChatSummary } from '../shared/chat-note.js';
import { answerAtDesk, type DeskAnswerPorts } from './desk-answer.js';
import { TURN_ABORTED, type AssistantTurnResult } from './assistant-turns.js';

const CHAT = 'chats/2026/12/cake.md';
const CALL = { id: 'answer-1', turnId: 't1', chat: CHAT, text: '> Which size?\nSmall', answers: [{ q: 'Which size?', ticks: [0] }] };

function world(outcome: () => AssistantTurnResult['outcome'] = () => ({ kind: 'answer', text: 'Good.' })) {
  const asked: [AskRequest, string][] = [];
  const said: unknown[] = [];
  const changes: unknown[] = [];
  const ports: DeskAnswerPorts = {
    listChats: async (): Promise<ChatSummary[]> => [{ path: CHAT, title: 'Cake', updated: null, note: 'v1::cake.md' }],
    noteDoc: (path, vaultId) => ({ path, body: '# Cake', vaultId: vaultId ?? null }),
    web: () => true,
    ask: async (request, taskId) => (asked.push([request, taskId]), { chatPath: CHAT, outcome: outcome() }),
    suggestChange: async (request) => void changes.push(request),
    answered: async (one) => void said.push(one),
  };
  return { ports, asked, said, changes };
}

describe('an answer given beside the chat, sent by the window (ADR-0223)', () => {
  it('goes out as a message of the chat with the note of the chat, and main hears where it stands', async () => {
    const { ports, asked, said } = world();
    await answerAtDesk(ports, CALL);
    expect(asked).toEqual([[expect.objectContaining({ question: CALL.text, chatPath: CHAT, note: { path: 'cake.md', body: '# Cake', vaultId: 'v1' }, noteKey: 'v1::cake.md', web: true, answers: CALL.answers, typed: true }), 't1']]);
    expect(said).toEqual([{ id: 'answer-1', chat: CHAT }]);
  });

  it('a note a model writes anew becomes a proposal on that note', async () => {
    const { ports, changes } = world(() => ({ kind: 'edit', after: '# Small cake', summary: 'Smaller.' }) as AssistantTurnResult['outcome']);
    await answerAtDesk(ports, CALL);
    expect(changes).toEqual([{ vaultId: 'v1', path: 'cake.md', after: '# Small cake', why: 'Smaller.' }]);
  });

  it('main hears of a stop, a failure and a call nobody can read, and waits for none of them', async () => {
    const failing = (message: string) => world(() => { throw new Error(message); });
    for (const [{ ports, said }, call, answer] of [
      [failing(TURN_ABORTED), CALL, { id: 'answer-1', cancelled: true }],
      [failing('no model'), CALL, { id: 'answer-1', error: 'no model' }],
      [world(), { ...CALL, answers: [] }, { id: 'answer-1', error: 'The answer has not the shape of one.' }],
    ] as const) {
      await answerAtDesk(ports, call);
      expect(said).toEqual([answer]);
    }
  });
});
