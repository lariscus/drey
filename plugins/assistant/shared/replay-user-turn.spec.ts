import { describe, expect, it } from 'vitest';
import { buildReplayMessages } from './chat-replay';
import type { ChatNoteTurn } from './chat-note';

/**
 * ADR-0141 (review of the one read point, H1): an earlier owner's turn's file is judged again at every replay for the
 * turn's reader. A refused one is never read and stands as a line; its turn is rebuilt rather than replayed as sent
 * (the sent message holds the body), and a quote from a refused file leaves the question.
 */
const CANARY = 'CANARY-REPLAY-41c8';

function turn(overrides: Partial<ChatNoteTurn>): ChatNoteTurn {
  return { role: 'user', at: null, meta: {}, text: '', attachments: [], tool: [], context: [], contextStatus: null, start: 0, ...overrides };
}

const answer = turn({ role: 'assistant', text: 'An answer.' });

describe('the replay of an earlier turn at the read point', () => {
  it('reads no refused attachment, says so in one line, and reads the others with the turn index', async () => {
    const reads: Array<[string, number]> = [];
    const { messages, warnings } = await buildReplayMessages(
      [turn({ text: 'q', attachments: [{ kind: 'note', path: 'secret/s.md' }, { kind: 'note', path: 'open/a.md' }] }), answer],
      async (path, index) => {
        reads.push([path, index]);
        return path === 'secret/s.md' ? CANARY : 'A body';
      },
      { closed: (index, path) => (index === 0 && path === 'secret/s.md' ? 'its folder is closed to this connection' : null) },
    );
    expect(reads).toEqual([['open/a.md', 0]]);
    const content = String(messages[0]?.content);
    expect(content).not.toContain(CANARY);
    expect(content).toContain('[attachment secret/s.md is left out here: its folder is closed to this connection]');
    expect(content).toContain('FILE (open/a.md):\nA body');
    expect(warnings).toEqual(['attachment closed: secret/s.md']);
  });

  it('rebuilds a turn whose message was sent with a now refused body instead of replaying it as sent', async () => {
    const sent = new Map([[0, `q\n\nFILE (secret/s.md):\n${CANARY}`]]);
    const { messages } = await buildReplayMessages(
      [turn({ text: 'q', attachments: [{ kind: 'note', path: 'secret/s.md' }] }), answer],
      async () => CANARY,
      { sent, closed: () => 'closed' },
    );
    expect(String(messages[0]?.content)).not.toContain(CANARY);
    expect(String(messages[0]?.content)).toContain('q');
  });

  it('takes a quote from a refused file out of the question, and replays as sent where nothing is refused', async () => {
    const quoted = turn({ text: `> ${CANARY}\n\nwhat is this?`, meta: { selection: { path: 'secret/s.md', vault: 'v1' } } });
    const refused = await buildReplayMessages([quoted, answer], async () => null, { sent: new Map([[0, `> ${CANARY}\n\nwhat is this?`]]), quoteClosed: (index) => index === 0 });
    expect(String(refused.messages[0]?.content)).not.toContain(CANARY);
    expect(String(refused.messages[0]?.content)).toContain('what is this?');

    const open = await buildReplayMessages([quoted, answer], async () => null, { sent: new Map([[0, 'AS SENT']]), quoteClosed: () => false, closed: () => null });
    expect(open.messages[0]?.content).toBe('AS SENT');
  });

  it('leaves a refused image out instead of naming it', async () => {
    const { messages } = await buildReplayMessages([turn({ text: 'q', attachments: [{ kind: 'image', path: 'secret/x.png', alt: '' }] }), answer], async () => null, {
      closed: () => 'closed',
    });
    expect(String(messages[0]?.content)).not.toContain('[image attached: secret/x.png]');
  });
});
