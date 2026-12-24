import { describe, expect, it } from 'vitest';
import { ConversationTurnsService, type ConversationTurnsBackend } from './conversation-turns.service';
import type { ConversationTarget, ConversationThread, TurnRequest } from '../../../shared/plugin-api/renderer';
import type { AdmittedAttachments } from '../../../shared/conversation';

/**
 * SDK 1.189 (ADR-0141): a target's turn names the target to main's admit, so main admits for the reader its plugin
 * registered; when main says an admitted file came from a *Private* folder, the target's `send` carries `readPrivate`.
 */
const empty: ConversationThread = { id: 's', title: 'Chat', messages: [] };
const turn: TurnRequest = { turnId: 't1', conversation: { id: null }, text: 'Read this', vaults: ['v1'], attachments: [{ kind: 'file', path: 'diary/d.md' }] };

function backend(answer: AdmittedAttachments, asked: (string | undefined)[]): ConversationTurnsBackend {
  return {
    conversationTurn: () => Promise.resolve({ text: '' }),
    conversationCancel: () => Promise.resolve(false),
    conversationAdmit: (_attachments, _selections, targetId) => (asked.push(targetId), Promise.resolve(answer)),
    onConversationSink: () => () => undefined,
  };
}

function target(seen: unknown[]): ConversationTarget {
  return {
    readsFiles: () => true,
    id: 'tickets.mission-control',
    label: 'Pia',
    stops: true,
    thread: async () => empty,
    send: async (_text, options) => (seen.push(options), empty),
    act: async () => empty,
    newThread: async () => empty,
  };
}

async function run(answer: AdmittedAttachments): Promise<{ readonly asked: (string | undefined)[]; readonly seen: unknown[] }> {
  const asked: (string | undefined)[] = [];
  const seen: unknown[] = [];
  const service = new ConversationTurnsService();
  service.useBackend(backend(answer, asked));
  await service.start('tickets.mission-control', turn, {}, { targets: [target(seen)] }).result;
  return { asked, seen };
}

describe('a target turn with a Private attachment (SDK 1.189)', () => {
  it('names the target to main and sends readPrivate when main marked the admit private', async () => {
    const { asked, seen } = await run({ admitted: [{ kind: 'file', path: 'diary/d.md', text: 'secret' }], refused: [], private: true });
    expect(asked).toEqual(['tickets.mission-control']);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ readPrivate: true, signal: expect.any(AbortSignal) });
    expect((seen[0] as { context?: string }).context).toContain('secret');
  });

  it('names a long Private file to a model that reads files itself, and still binds the conversation', async () => {
    const { seen } = await run({ admitted: [{ kind: 'file', path: 'diary/d.md', text: 'secret '.repeat(1000), vaultId: 'v1' }], refused: [], private: true });
    expect(seen[0]).toMatchObject({ readPrivate: true, context: expect.stringContaining('ATTACHED FILE v1:diary/d.md [named only') });
    expect((seen[0] as { context?: string }).context).not.toContain('secret');
  });

  it('sends no readPrivate when nothing admitted came from a Private folder', async () => {
    const { seen } = await run({ admitted: [], refused: [{ path: 'diary/d.md', reason: 'closed' }] });
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toHaveProperty('readPrivate');
  });
});
