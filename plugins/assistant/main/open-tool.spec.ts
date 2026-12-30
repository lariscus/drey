import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_CONFIG, normalizeAppConfig } from '../../../shared/app-config';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { ToolSpec } from '../../../shared/llm';
import type { AskRequest } from '../shared/ask';
import type { OpenCall } from '../shared/open';
import { ChatEngine } from './chat-engine';
import { Opener, OpenRelay } from './open-tool';

const HIS: AskRequest = { question: 'Show me the plan', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: ['v1'], web: false, typed: true, window: 7 };

/** One answer whose model calls `open` at once; the window opens all it is asked for. */
async function answered(request: Partial<AskRequest>, args: Record<string, unknown>) {
  const files = new Map<string, string>();
  const sent: [number, OpenCall][] = [];
  const named: unknown[] = [];
  const relay = new OpenRelay((windowId, call) => {
    sent.push([windowId, call]);
    queueMicrotask(() => relay.settle({ id: call.id, verdict: { ok: true, title: 'plan.md' } }));
  });
  let offered = false;
  let answer = '';
  const engine = new ChatEngine(
    new VaultChatNoteStore({ read: async (path) => files.get(path)!, writeAnnounced: async (path, content) => void files.set(path, content), listMarkdownFiles: async () => [...files.keys()] }),
    () => normalizeAppConfig({ llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'lmstudio', model: 'm' } }),
    async (_messages, options) => {
      const own = options as { tools?: readonly ToolSpec[]; onToolCall?: (name: string, args: string) => Promise<string> };
      offered = own.tools?.some(({ name }) => name === 'open') === true;
      answer = (await own.onToolCall?.('open', JSON.stringify(args))) ?? '';
      return { text: 'There.', toolTrace: [] };
    },
    () => ({ tools: true, streaming: false, sessions: false, modelListing: true, imageAttachments: false }),
    {
      readVaultText: async () => null,
      listVaults: async () => [{ id: 'v1', name: 'Home', active: true }],
      resolveAssetPath: () => null,
      picturesOf: async () => [],
      pagesOf: async () => [],
      onDelta: () => undefined,
      onReasoning: () => undefined,
      onToolEvent: () => undefined,
      tasksTool: () => null,
      templateTools: () => null,
      opener: new Opener({
        abilities: {
          openers: () => [{ kind: 'bed', names: 'a bed, by its number' }],
          openNamed: async (one) => (named.push([one.windowId, one.kind, one.name]), one.name === '1' ? { ability: 'garden', title: 'Bed 1' } : { why: 'there is no such bed.' }),
        },
        window: relay,
        workspaceId: async () => 'w1',
        line: (name) => `Opened ${name}`,
      }),
    },
  );
  await engine.ask({ ...HIS, ...request });
  return { offered, answer, sent, named };
}

describe('open', () => {
  it('goes to the window his message came from, and what a plugin has to that plugin', async () => {
    const file = await answered({}, { kind: 'file', name: 'plan', heading: 'Costs' });
    expect(file.sent).toEqual([[7, { id: expect.any(String), kind: 'file', name: 'plan', heading: 'Costs' }]]);
    expect(file.answer).toMatch(/^Opened plan\.md\. /);
    const bed = await answered({}, { kind: 'bed', name: '1' });
    expect([bed.named, bed.sent, bed.answer]).toEqual([[[7, 'bed', '1']], [], expect.stringMatching(/^Opened Bed 1\. /)]);
    expect((await answered({}, { kind: 'bed', name: '2' })).answer).toBe('Error: there is no such bed. Nothing was opened.');
  });

  it.each<[string, Partial<AskRequest>]>([
    ['words a plugin put into the chat', { typed: undefined }],
    ['a page outside Drey', { away: true }],
    ['a turn that no window sent', { window: undefined }],
    ['a reply in a comment thread', { reply: 'Shorter.' }],
  ])('opens nothing for %s', async (_case, request) => {
    const { offered, answer, sent, named } = await answered(request, { kind: 'bed', name: '1' });
    expect([offered, sent, named]).toEqual([false, [], []]);
    expect(answer === '' || answer.startsWith('Error: there is no tool "open"')).toBe(true);
  });
});
