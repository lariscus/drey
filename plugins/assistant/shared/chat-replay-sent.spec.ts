import { describe, expect, it } from 'vitest';
import { appendTurn, parseChatNote, type ChatNoteTurn } from './chat-note';
import { buildReplayMessages } from './chat-replay';

function turn(overrides: Partial<ChatNoteTurn>): ChatNoteTurn {
  return {
    role: 'user',
    at: null,
    meta: {},
    text: '',
    attachments: [],
    tool: [],
    context: [],
    contextStatus: null,
    start: 0,
    ...overrides,
  };
}

const NOTE = { kind: 'note' as const, path: 'c.md' };

describe('chat-replay — past user turns replay as they were sent (req-349)', () => {
  it('uses the message of the turn as it went out, and never reads the attachment again', async () => {
    const reads: string[] = [];
    const { messages } = await buildReplayMessages(
      [turn({ text: 'q', attachments: [NOTE] }), turn({ role: 'assistant', text: 'a' })],
      async (path) => {
        reads.push(path);
        return 'FRESH';
      },
      { sent: new Map([[0, 'INSTRUCTION / QUESTION:\nq\n\nDOCUMENT (c.md):\nAS SENT']]) },
    );

    expect(messages[0].content).toBe('INSTRUCTION / QUESTION:\nq\n\nDOCUMENT (c.md):\nAS SENT');
    expect(reads).toEqual([]);
  });

  it('replays an applied edit with the document only where no tool call made it', async () => {
    const edit = { kind: 'edit' as const, path: 'c.md', applied: true, after: 'THE WHOLE DOCUMENT' };
    const withCalls = await buildReplayMessages(
      [
        turn({ text: 'q' }),
        turn({
          role: 'assistant',
          text: 'Wrote it.',
          tool: [
            { kind: 'call', id: 't', name: 'vault_edit', arguments: '{}' },
            { kind: 'result', id: 't', content: 'Edited c.md.' },
            edit,
          ],
        }),
      ],
      async () => null,
    );
    const fence = await buildReplayMessages(
      [turn({ text: 'q' }), turn({ role: 'assistant', text: '[Proposed a change to `c.md`]', tool: [edit] })],
      async () => null,
    );

    expect(JSON.stringify(withCalls.messages)).not.toContain('THE WHOLE DOCUMENT');
    expect(JSON.stringify(withCalls.messages)).toContain('[Applied change to c.md]');
    expect(JSON.stringify(fence.messages)).toContain('THE WHOLE DOCUMENT');
  });
});

describe('chat note — the counters of a turn (req-349)', () => {
  it('round-trips through the meta comment of the answer', () => {
    const usage = { inputTokens: 270, outputTokens: 190, cacheReadTokens: 4020, cacheCreationTokens: 320, rounds: 1 };
    const text = appendTurn('---\nkind: chat\n---\n', turn({ role: 'assistant', text: 'ok', meta: { model: 'm', durationMs: 5, usage } }));

    expect(parseChatNote(text).turns[0].meta).toEqual({ model: 'm', durationMs: 5, usage });
  });

  it('reads a counter pair without cache fields, and ignores a mangled record', () => {
    const plain = '## Assistant\n<!-- drey: {"usage":{"inputTokens":10,"outputTokens":4}} -->\n\nok\n';
    const mangled = '## Assistant\n<!-- drey: {"usage":{"inputTokens":"x"}} -->\n\nok\n';

    expect(parseChatNote(plain).turns[0].meta.usage).toEqual({ inputTokens: 10, outputTokens: 4 });
    expect(parseChatNote(mangled).turns[0].meta.usage).toBeUndefined();
  });
});
