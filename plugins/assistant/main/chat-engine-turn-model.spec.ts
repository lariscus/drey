import { describe, expect, it } from 'vitest';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { AskRequest } from '../shared/ask';
import type { ChatMessage, LlmCapabilities, LlmChatResult } from '../../../shared/llm';
import type { AppConfig } from '../../../shared/app-config';
import type { SdkTaskRecord, TaskQueryProvider } from '../../../shared/plugin-api';
import { decideAccess, vaultAccessOf, type AccessWorkspace, type VaultAccess } from '../../../shared/vault-tools';
import { gatedTasks, runTasksListTool, TASKS_LIST_SPEC } from './tasks-tool';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';

/**
 * Milestone 937, review round 4, H3: what rides a turn by itself — the task list (the Vault chip's sections are
 * gone, owner 2026-12-20) — is judged for the model of the connection. A `-cloud` one, which a program on this computer
 * hands on: nothing of the Private folder reaches the outbound request, and the tasks tool's answer lists no task of it.
 */
const CANARY = 'CANARY-TURN-MODEL-7d21';
const VAULTS = [{ id: 'v1', name: 'Home', active: true }] as const;
const WORKSPACES: AccessWorkspace[] = [{ active: true, pia: { default: 'open', folders: { 'main/private': 'local' } }, sources: [{ name: 'Home', kind: 'main', vaultId: 'v1' }] }];
const SETTINGS_LOCAL: AppConfig = {
  ...DEFAULT_APP_CONFIG,
  llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'openai-compat', model: 'm1', baseUrl: 'http://127.0.0.1:1234/v1', mayReadPrivate: true },
};
const SETTINGS_CLOUD: AppConfig = { ...SETTINGS_LOCAL, llm: { ...SETTINGS_LOCAL.llm, model: 'm1-cloud' } };
const CAPS: LlmCapabilities = { tools: true, streaming: false, sessions: true, modelListing: false, imageAttachments: false };
/** What the index of the Assistant did before round 4 when no access was handed in: the model in Settings. */
const SETTINGS_ACCESS = async (): Promise<VaultAccess | undefined> => vaultAccessOf(WORKSPACES, true);

const task = (path: string, text: string): SdkTaskRecord => ({ path, vaultId: 'v1', line: 1, text, done: false, kind: 'checkbox', heading: null, tags: [], due: null, priority: null });
const INDEX: TaskQueryProvider = {
  query: async () => [task('private/p.md', `Pay ${CANARY}`), task('open/a.md', 'Water the plants')],
  setDone: async (record) => record,
};

function askRequest(overrides: Partial<AskRequest>): AskRequest {
  return {
    question: 'what is open?',
    note: { path: 'open/n.md', vaultId: 'v1', body: 'A note.' },
    extraFiles: [],
    images: [],
    chatPath: null,
    noteKey: null,
    vaultIds: ['v1'],
    web: false,
    ...overrides,
  } as AskRequest;
}

function harness(settings: AppConfig = SETTINGS_LOCAL) {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const outbound: string[] = [];
  const toolAnswers: string[] = [];
  const handedIn: { tasks: VaultAccess | undefined | 'none' } = { tasks: 'none' };
  const ports: ChatEnginePorts = {
    readVaultText: async () => null,
    listVaults: async () => VAULTS,
    workspaces: async () => WORKSPACES,
    resolveAssetPath: () => null,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: (access, _onPrivate, vaultIds) => {
      const right = access ?? SETTINGS_ACCESS;
      const provider = gatedTasks(INDEX, async () => {
        const value = await right();
        handedIn.tasks = value;
        return value;
      }, () => [...vaultIds]);
      return { spec: TASKS_LIST_SPEC, run: (argsJson) => runTasksListTool(provider, argsJson), query: (opts) => provider.query(opts) };
    },
    templateTools: () => null,
  };
  const engine = new ChatEngine(
    store,
    () => settings,
    async (messages: readonly ChatMessage[], raw) => {
      outbound.push(JSON.stringify(messages));
      const options = (raw ?? {}) as { onToolCall?: (name: string, argsJson: string) => Promise<string> };
      if (options.onToolCall !== undefined) {
        toolAnswers.push(await options.onToolCall('tasks_list', '{}'));
      }
      const result: LlmChatResult = { text: 'Answer.', toolTrace: [] };
      return result;
    },
    () => CAPS,
    ports,
  );
  return { engine, outbound, toolAnswers, handedIn };
}

const closesPrivate = (access: VaultAccess | undefined | 'none'): boolean =>
  access !== 'none' && access !== undefined && decideAccess(access, 'v1', 'private/p.md') !== 'open';

describe('H3: a hosted model behind an address on this computer', () => {
  it('nothing of the Private folder rides the outbound request (no Vault chip: no section rides by itself)', async () => {
    const h = harness(SETTINGS_CLOUD);
    await h.engine.ask(askRequest({}));
    expect(h.outbound.length).toBeGreaterThan(0);
    expect(h.outbound.join('\n')).not.toContain(CANARY);
  });

  it('the tasks tool lists no task of the Private folder', async () => {
    const h = harness(SETTINGS_CLOUD);
    await h.engine.ask(askRequest({}));
    expect(h.toolAnswers).toHaveLength(1);
    expect(h.toolAnswers[0]).not.toContain(CANARY);
    expect(closesPrivate(h.handedIn.tasks)).toBe(true);
  });

  it('the same turn on a local model sees both', async () => {
    const h = harness();
    await h.engine.ask(askRequest({}));
    expect(h.toolAnswers[0]).toContain(CANARY);
    expect(h.toolAnswers[0]).toContain('Water the plants');
  });
});
