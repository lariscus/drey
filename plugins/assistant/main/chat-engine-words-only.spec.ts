import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../../shared/app-config';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import { cancelledError, isAbortError } from '../../../shared/abort';
import type { LlmChatResult } from '../../../shared/llm';
import type { AccessWorkspace } from '../../../shared/vault-tools';
import type { AskRequest } from '../shared/ask';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';

/**
 * ADR-0141 rule 3 for a model without tools: Drey itself writes its answer into the note's comments, as a suggestion or
 * a reply. A conversation that read *Private* asks before such an answer lands outside *Private*, as the tools do.
 */
const WORKSPACES: AccessWorkspace[] = [{ active: true, pia: { default: 'open', folders: { 'main/private': 'local' } }, sources: [{ name: 'Home', kind: 'main', vaultId: 'v1' }] }];
const CONFIG: AppConfig = {
  ...DEFAULT_APP_CONFIG,
  llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'openai-compat', model: 'm1', baseUrl: 'http://127.0.0.1:1234/v1', mayReadPrivate: true },
};
const PRIVATE_FILE = { path: 'private/health.md', body: 'PRIVATE BODY', vaultId: 'v1' };
const OPEN_NOTE = { path: 'notes/plan.md', body: '# Plan\n', vaultId: 'v1' };
const REWRITE = 'Done.\n\n```document\n# Plan\n\nPRIVATE BODY\n```';

function harness(reply: LlmChatResult, options: { readonly tools?: boolean; readonly approve?: boolean; readonly landing?: string; readonly waits?: boolean } = {}) {
  const files = new Map<string, string>();
  const asked: { path: string; vaultId?: string; before: string; after: string }[] = [];
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const ports: ChatEnginePorts = {
    readVaultText: async (path) => `BODY OF ${path}`,
    listVaults: async () => [{ id: 'v1', name: 'Home', active: true }],
    workspaces: async () => WORKSPACES,
    activeVaultId: async () => 'v1',
    resolveAssetPath: () => null,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => null,
    templateTools: () => null,
    sentence: (key) => `catalog: ${key}`,
    landingOf: async (path) => options.landing ?? path,
    confirmOutside: async (change, signal) => {
      asked.push(change);
      return options.waits === true ? new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(cancelledError()), { once: true })) : options.approve === true;
    },
  };
  const caps = { tools: options.tools === true, streaming: false, sessions: false, modelListing: false, imageAttachments: false };
  const engine = new ChatEngine(store, () => CONFIG, async () => reply, () => caps, ports);
  const ask = (over: Partial<AskRequest>, signal?: AbortSignal) => engine.ask({ question: 'q', note: OPEN_NOTE, extraFiles: [PRIVATE_FILE], images: [], chatPath: null, noteKey: null, vaultIds: [], web: false, ...over }, undefined, signal);
  return { ask, asked, files };
}

describe('an answer of a model without tools that lands in a note', () => {
  it('asks before a rewrite becomes a suggestion outside Private, and drops it when declined', async () => {
    const h = harness({ text: REWRITE });
    const { outcome } = await h.ask({});
    expect(h.asked).toEqual([{ path: 'notes/plan.md', vaultId: 'v1', before: '# Plan\n', after: '# Plan\n\nPRIVATE BODY\n', reason: 'private-read' }]);
    expect(outcome).toEqual({ kind: 'answer', text: 'Done.' });
  });

  it('keeps the rewrite when he agrees', async () => {
    const h = harness({ text: REWRITE }, { approve: true });
    expect((await h.ask({})).outcome.kind).toBe('edit');
  });

  it('does not ask for a note in Private, nor in a conversation that read none', async () => {
    const inside = harness({ text: REWRITE });
    expect((await inside.ask({ note: { ...OPEN_NOTE, path: 'private/plan.md' } })).outcome.kind).toBe('edit');
    const unbound = harness({ text: REWRITE });
    expect((await unbound.ask({ extraFiles: [] })).outcome.kind).toBe('edit');
    expect([...inside.asked, ...unbound.asked]).toEqual([]);
  });

  it('judges a note where a link of it lands', async () => {
    const h = harness({ text: REWRITE }, { landing: 'notes/real.md' });
    await h.ask({ note: { ...OPEN_NOTE, path: 'private/link.md' } });
    expect(h.asked).toHaveLength(1);
  });

  it('asks before the words become a reply in a thread, and holds them when declined', async () => {
    const h = harness({ text: 'It says PRIVATE BODY.' });
    const declined = await h.ask({ reply: 'THREAD c1' });
    expect(h.asked).toEqual([{ path: 'notes/plan.md', vaultId: 'v1', before: '', after: 'It says PRIVATE BODY.', mode: 'reply', reason: 'private-read' }]);
    expect(declined.held).toBe(true);
    const agreed = await harness({ text: 'It says PRIVATE BODY.' }, { approve: true }).ask({ reply: 'THREAD c1' });
    expect(agreed.held).toBeUndefined();
  });

  it('Stop ends the question as a stopped turn: nothing is declined and the question is not kept', async () => {
    const h = harness({ text: REWRITE }, { waits: true });
    const stop = new AbortController();
    const turn = h.ask({}, stop.signal).catch((error: unknown) => error);
    await vi.waitFor(() => expect(h.asked).toHaveLength(1));
    stop.abort();
    expect(isAbortError(await turn)).toBe(true);
    expect([...h.files.values()].join('')).not.toContain('The change was not made');
  });

  it('holds the words of a model that answered with its tools: they are for the chat', async () => {
    const h = harness({ text: 'Answered in the thread.' }, { tools: true });
    const result = await h.ask({ reply: 'THREAD c1' });
    expect(h.asked).toEqual([]);
    expect(result.held).toBe(true);
  });
});
