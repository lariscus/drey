import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { AskRequest } from '../shared/ask';
import type { ChatMessage, LlmCapabilities, LlmChatResult } from '../../../shared/llm';
import type { AppConfig } from '../../../shared/app-config';
import type { SdkTaskRecord, TaskQueryProvider } from '../../../shared/plugin-api';
import type { AccessWorkspace, VaultAccess } from '../../../shared/vault-tools';
import { gatedTasks, runTasksListTool, TASKS_LIST_SPEC } from './tasks-tool';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';

/**
 * req-1007 (owner, 2026-12-17/20): the list is *Private*, and only a connection the owner switched to *May read
 * private folders* reads it — wherever the model runs. A loopback preset without the flag gets nothing of a Private
 * folder into its outbound request; a hosted provider with the flag does. A *Deny* folder stays closed both ways, and
 * a setup with no Private folder reads the same whatever the flag.
 */
const PRIVATE_CANARY = 'CANARY-PRIVATE-FLAG-3e71';
const DENY_CANARY = 'CANARY-DENY-FLAG-a40c';
const VAULTS = [{ id: 'v1', name: 'Home', active: true }] as const;
const RULES: AccessWorkspace = { active: true, pia: { default: 'open', folders: { 'main/private': 'local', 'main/closed': 'none' } }, sources: [{ name: 'Home', kind: 'main', vaultId: 'v1' }] };
const NO_PRIVATE: AccessWorkspace = { active: true, pia: { default: 'open', folders: { 'main/closed': 'none' } }, sources: [{ name: 'Home', kind: 'main', vaultId: 'v1' }] };
const CAPS: LlmCapabilities = { tools: true, streaming: false, sessions: true, modelListing: false, imageAttachments: false };

const LOOPBACK_UNFLAGGED: AppConfig = { ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'lmstudio', model: 'qwen3', baseUrl: 'http://127.0.0.1:1234/v1', mayReadPrivate: false } };
const HOSTED_FLAGGED: AppConfig = { ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'anthropic', model: 'claude-x', baseUrl: 'https://api.anthropic.com', mayReadPrivate: true } };

const task = (path: string, text: string): SdkTaskRecord => ({ path, vaultId: 'v1', line: 1, text, done: false, kind: 'checkbox', heading: null, tags: [], due: null, priority: null });
const INDEX: TaskQueryProvider = {
  query: async () => [task('private/p.md', `Pay ${PRIVATE_CANARY}`), task('closed/c.md', `Call ${DENY_CANARY}`), task('open/a.md', 'Water the plants')],
  setDone: async (record) => record,
};

function askRequest(overrides: Partial<AskRequest>): AskRequest {
  return { question: 'what is open?', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: ['v1'], web: false, ...overrides } as AskRequest;
}

/** The outbound requests: every message list the model is sent, and every tool answer it reads in its next round. */
function harness(config: AppConfig, workspace: AccessWorkspace = RULES) {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const outbound: string[] = [];
  const ports: ChatEnginePorts = {
    readVaultText: async () => null,
    listVaults: async () => VAULTS,
    workspaces: async () => [workspace],
    resolveAssetPath: () => null,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: (access, _onPrivate, vaultIds) => {
      const provider = gatedTasks(INDEX, async (): Promise<VaultAccess | undefined> => access(), () => [...vaultIds]);
      return { spec: TASKS_LIST_SPEC, run: (argsJson) => runTasksListTool(provider, argsJson), query: (opts) => provider.query(opts) };
    },
    templateTools: () => null,
  };
  const engine = new ChatEngine(
    store,
    () => config,
    async (messages: readonly ChatMessage[], raw) => {
      outbound.push(JSON.stringify(messages));
      const options = (raw ?? {}) as { onToolCall?: (name: string, argsJson: string) => Promise<string> };
      if (options.onToolCall !== undefined) {
        outbound.push(await options.onToolCall('tasks_list', '{}'));
      }
      const result: LlmChatResult = { text: 'Answer.', toolTrace: [] };
      return result;
    },
    () => CAPS,
    ports,
  );
  return { engine, outbound };
}

const privateNote = { path: 'private/p.md', vaultId: 'v1', body: `A private note: ${PRIVATE_CANARY}` };
const deniedNote = { path: 'closed/c.md', vaultId: 'v1', body: `A denied note: ${DENY_CANARY}` };

// The prompt names the time: two turns that are compared are asked in the same minute.
beforeEach(() => void vi.useFakeTimers({ now: new Date(2026, 10, 24, 10, 0), toFake: ['Date'] }));
afterEach(() => void vi.useRealTimers());

describe('req-1007: the flag May read private folders, never the address, opens a Private folder', () => {
  it('a loopback preset without the flag: neither the attached Private note nor its task reaches the outbound request', async () => {
    const h = harness(LOOPBACK_UNFLAGGED);
    await h.engine.ask(askRequest({ note: privateNote }));
    expect(h.outbound.length).toBeGreaterThan(1);
    expect(h.outbound.join('\n')).not.toContain(PRIVATE_CANARY);
    expect(h.outbound.join('\n')).toContain('Water the plants');
  });

  it('a hosted provider with the flag: the Private note and its task reach the outbound request', async () => {
    const h = harness(HOSTED_FLAGGED);
    await h.engine.ask(askRequest({ note: privateNote }));
    expect(h.outbound.join('\n')).toContain(PRIVATE_CANARY);
  });

  it('a -cloud model on the flagged connection stays off', async () => {
    const h = harness({ ...HOSTED_FLAGGED, llm: { ...HOSTED_FLAGGED.llm, model: 'gpt-oss:120b-cloud' } });
    await h.engine.ask(askRequest({ note: privateNote }));
    expect(h.outbound.join('\n')).not.toContain(PRIVATE_CANARY);
  });

  it('Deny stays closed with the flag and without', async () => {
    for (const config of [HOSTED_FLAGGED, LOOPBACK_UNFLAGGED]) {
      const h = harness(config);
      await h.engine.ask(askRequest({ note: deniedNote }));
      expect(h.outbound.join('\n')).not.toContain(DENY_CANARY);
    }
  });

  it('with no Private folder the flag changes nothing: the same requests either way', async () => {
    const open = { path: 'open/a.md', vaultId: 'v1', body: 'An open note.' };
    const on = harness(HOSTED_FLAGGED, NO_PRIVATE);
    const off = harness({ ...HOSTED_FLAGGED, llm: { ...HOSTED_FLAGGED.llm, mayReadPrivate: false } }, NO_PRIVATE);
    await on.engine.ask(askRequest({ note: open }));
    await off.engine.ask(askRequest({ note: open }));
    expect(off.outbound).toEqual(on.outbound);
    expect(on.outbound.join('\n')).toContain('An open note.');
  });
});
