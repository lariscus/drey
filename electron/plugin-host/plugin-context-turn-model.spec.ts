import { answerText } from '../../shared/llm';
import { describe, expect, it, vi } from 'vitest';
import { defaultToolsConfig } from '../../shared/app-config';
import type { VaultFileEntry, VaultStatus } from '../../shared/ipc-api';
import type { FolderWorkspace } from '../../shared/vault-tools';
import type { LlmChatOptions } from '../llm';
import { VaultTools, type VaultToolDeps } from '../mcp';
import { ReadPoint } from '../access/read-point';
import { ROUTE_CHANGED } from '../access/request-route';
import { buildLlmContext } from './plugin-context';
import { NO_LINKS } from '../../shared/no-links.fixture';

/**
 * The read point's reader of a call (ADR-0141): a model picked for ONE turn (`options.model`) is the
 * model the host's half judges by — the vault tools' gate and the repository reach follow it, with the connection's
 * flag. A call that let through something of a Private folder says so (`vaultToolsReadPrivate`, SDK 1.188).
 */
const CANARY = 'CANARY-TURN-MODEL-91be';
const DENIED = 'CANARY-DENY-5c0a';
const NOTES: Record<string, string> = { 'private/p.md': `# Private\n${CANARY}`, 'open/a.md': '# Open\nan ordinary note', 'closed/c.md': `# Closed\n${DENIED}`, 'open/long.md': 'a line of a long note\n'.repeat(3000) };
const WORKSPACE: FolderWorkspace = {
  id: 'n',
  name: 'Notes', active: true, pia: { default: 'open', folders: { 'main/private': 'local', 'main/closed': 'none' } }, sources: [{ name: 'Notes', kind: 'main', vaultId: 'notes' }] };
const LOCAL_MODEL = 'qwen3';
const CLOUD_MODEL = 'gpt-oss:120b-cloud';

function vaultTools(asked: string[] = []): VaultTools {
  const files = Object.keys(NOTES);
  const deps: VaultToolDeps = {
    vault: {
      listVaults: () => [{ id: 'notes', name: 'Notes', path: '/n', exists: true, active: true } as VaultStatus],
      getActiveVaultId: () => 'notes',
      listFiles: async () => files.map((p): VaultFileEntry => ({ name: p, relativePath: p, type: 'file' })),
      listMarkdownFiles: async () => files,
      readFile: async (p) => {
        const content = NOTES[p];
        if (content === undefined) {
          throw new Error('missing');
        }
        return { content, modifiedMs: 1 };
      },
      writeFile: async () => 1,
      deleteEntry: async () => ({ trashed: false }),
      ...NO_LINKS,
    },
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } }),
    confirmWrite: async (change) => (asked.push(change.path), false),
    approve: async () => true,
    rename: async (request) => ({ path: request.toRel, written: [], buffers: [], assets: [], failed: [] }),
    announce: () => undefined,
    announceRefresh: () => undefined,
  };
  return new VaultTools(deps);
}

function harness(settingsModel: string, connection: { readonly provider?: string; readonly baseUrl?: string; readonly mayReadPrivate?: boolean; readonly contextWindows?: Record<string, number> } = { mayReadPrivate: true }) {
  const answers: string[] = [];
  const asked: string[] = [];
  const tools = { ...defaultToolsConfig(), vault: { write: 'auto' as const } };
  const reach: boolean[] = [];
  const efforts: unknown[] = [];
  const script: Array<[string, Record<string, unknown>] | (() => void)> = [];
  const llmConfig = { enabled: true, provider: 'openai-compat', baseUrl: 'http://127.0.0.1:1234/v1', model: settingsModel, ...connection };
  const readPoint = new ReadPoint({
    workspaces: () => [WORKSPACE],
    repositories: { isEnabled: () => false, state: () => { throw new Error('unused'); } },
    connection: () => llmConfig,
  });
  const deps = {
    appConfig: { get: () => ({ assistant: { name: '' }, llm: llmConfig, tools }) },
    llm: {
      chat: async (_messages: unknown, options: LlmChatOptions) => {
        efforts.push(options.effort);
        // One round per tool call, then the closing round — each goes out after the caller's check.
        for (const step of script) {
          options.beforeRound?.();
          if (typeof step === 'function') {
            step();
            continue;
          }
          answers.push(answerText(await options.onToolCall!(step[0], JSON.stringify(step[1]))));
        }
        options.beforeRound?.();
        return { text: 'ok' };
      },
      capabilities: () => ({}),
    },
    llmTasks: { run: <T>(_t: string | undefined, fn: (signal: AbortSignal) => Promise<T>) => fn(new AbortController().signal) },
    vaultManager: { listVaults: () => [{ id: 'notes', name: 'Notes', path: '/n', exists: true, active: true }], getActiveVaultId: () => 'notes' },
    vaultTools: vaultTools(asked),
    readPoint,
    repoTools: { tools: { specs: () => [], run: vi.fn() }, repositories: (mayReadPrivate: boolean) => (reach.push(mayReadPrivate), []) },
  };
  return { llm: buildLlmContext(deps as never), answers, reach, efforts, script, llmConfig, asked };
}

it('hands the effort level of a call on, and names none for a call without one', async () => {
  const h = harness(LOCAL_MODEL);
  await h.llm.chat([], { effort: 'high' });
  await h.llm.chat([]);
  expect(h.efforts).toEqual(['high', undefined]);
});

it('the window of the turn’s own model decides how much one answer of a tool holds', async () => {
  const h = harness(LOCAL_MODEL, { contextWindows: { [CLOUD_MODEL]: 200_000 } });
  h.script.push(['vault_read', { path: 'open/long.md' }]);
  await h.llm.chat([], { vaultTools: true, vaultToolsScope: ['notes'], model: CLOUD_MODEL });
  await h.llm.chat([], { vaultTools: true, vaultToolsScope: ['notes'] });
  expect(h.answers[0]).toContain('all 3000 lines]');
  expect(h.answers[1]).toContain('Continue with start_line=');
});

describe('H3: the turn’s own model decides the host’s half of the gate', () => {
  it('Settings’ model is local, the turn’s is a cloud model: the Private note is refused, the repositories are judged hosted', async () => {
    const h = harness(LOCAL_MODEL);
    h.script.push(['vault_read', { path: 'private/p.md' }]);
    await h.llm.chat([], { vaultTools: true, vaultToolsScope: ['notes'], repoTools: true, model: CLOUD_MODEL });
    expect(h.answers.join('\n')).not.toContain(CANARY);
    expect(h.reach).toEqual([false]);
  });

  it('Settings’ model is a cloud model, the turn’s is local: the turn reads the Private note', async () => {
    const h = harness(CLOUD_MODEL);
    h.script.push(['vault_read', { path: 'private/p.md' }]);
    await h.llm.chat([], { vaultTools: true, vaultToolsScope: ['notes'], repoTools: true, model: LOCAL_MODEL });
    expect(h.answers.join('\n')).toContain(CANARY);
    expect(h.reach).toEqual([true]);
  });
});

describe('req-1007: the connection\'s flag May read private folders decides the host\'s half, never the address', () => {
  it('a loopback preset without the flag: the Private note is refused, nothing of it reaches the model', async () => {
    const h = harness(LOCAL_MODEL, { mayReadPrivate: false });
    h.script.push(['vault_read', { path: 'private/p.md' }], ['vault_read', { path: 'open/a.md' }]);
    await h.llm.chat([], { vaultTools: true, vaultToolsScope: ['notes'], repoTools: true });
    expect(h.answers.join('\n')).not.toContain(CANARY);
    expect(h.answers.join('\n')).toContain('an ordinary note');
    expect(h.reach).toEqual([false]);
  });

  it('a hosted provider with the flag: the turn reads the Private note; Deny stays closed with the flag and without', async () => {
    const h = harness('claude-x', { provider: 'anthropic', baseUrl: 'https://api.anthropic.com', mayReadPrivate: true });
    h.script.push(['vault_read', { path: 'private/p.md' }], ['vault_read', { path: 'closed/c.md' }]);
    await h.llm.chat([], { vaultTools: true, vaultToolsScope: ['notes'], repoTools: true });
    expect(h.answers.join('\n')).toContain(CANARY);
    expect(h.answers.join('\n')).not.toContain(DENIED);
    const off = harness('claude-x', { provider: 'anthropic', baseUrl: 'https://api.anthropic.com', mayReadPrivate: false });
    off.script.push(['vault_read', { path: 'closed/c.md' }]);
    await off.llm.chat([], { vaultTools: true, vaultToolsScope: ['notes'] });
    expect(off.answers.join('\n')).not.toContain(DENIED);
    expect(h.reach).toEqual([true]);
  });
});

describe('the read point tells the caller when a call let through something of a Private folder', () => {
  it('a read or a search that showed a Private file reports it; one that showed none does not', async () => {
    const h = harness(LOCAL_MODEL);
    const reported: unknown[] = [];
    h.script.push(['vault_search', { query: 'ordinary' }], ['vault_read', { path: 'open/a.md' }], ['vault_search', { query: CANARY }], ['vault_read', { path: 'private/p.md' }]);
    await h.llm.chat([], { vaultTools: true, vaultToolsScope: ['notes'], vaultToolsReadPrivate: (call) => reported.push(call) });
    expect(reported).toEqual([
      { name: 'vault_search', argsJson: JSON.stringify({ query: CANARY }) },
      { name: 'vault_read', argsJson: JSON.stringify({ path: 'private/p.md' }) },
    ]);
  });

  it('a reader without the flag is refused the Private file and reports nothing', async () => {
    const h = harness(LOCAL_MODEL, { mayReadPrivate: false });
    const reported: unknown[] = [];
    h.script.push(['vault_read', { path: 'private/p.md' }]);
    await h.llm.chat([], { vaultTools: true, vaultToolsScope: ['notes'], vaultToolsReadPrivate: (call) => reported.push(call) });
    expect(h.answers.join('\n')).not.toContain(CANARY);
    expect(reported).toEqual([]);
  });
});

it('the caller hears in which vault each call worked, for its record', async () => {
  const h = harness(LOCAL_MODEL);
  const worked: string[] = [];
  h.script.push(['vault_read', { path: 'open/a.md' }], ['vault_list', {}], ['vault_read', { path: 'open/a.md', vault: 'elsewhere' }]);
  await h.llm.chat([], { vaultTools: true, vaultToolsScope: ['notes'], vaultToolsWorkedIn: (vaultId) => worked.push(vaultId) });
  expect(worked).toEqual(['notes', 'notes']);
});

describe('the record of a Private read stands before the model hears what was read', () => {
  it('the text waits until the caller has recorded it', async () => {
    const h = harness(LOCAL_MODEL);
    const seen: number[] = [];
    h.script.push(['vault_read', { path: 'private/p.md' }]);
    const recorded = async (): Promise<void> => {
      await new Promise((resolve) => setImmediate(resolve));
      seen.push(h.answers.length);
    };
    await h.llm.chat([], { vaultTools: true, vaultToolsScope: ['notes'], vaultToolsReadPrivate: recorded });
    expect([seen, h.answers.join('\n').includes(CANARY)]).toEqual([[0], true]);
  });

  it('a record that fails keeps the text back', async () => {
    const h = harness(LOCAL_MODEL);
    h.script.push(['vault_read', { path: 'private/p.md' }]);
    await h.llm.chat([], { vaultTools: true, vaultToolsScope: ['notes'], vaultToolsReadPrivate: () => Promise.reject(new Error('disk full')) }).catch(() => undefined);
    expect(h.answers.join('\n')).not.toContain(CANARY);
  });
});

describe('M3: a request stays on the connection it was judged on', () => {
  it('Settings switch to another connection mid-call: no further tool runs and the call rejects before the next round', async () => {
    const h = harness(LOCAL_MODEL);
    h.script.push(['vault_read', { path: 'private/p.md' }], () => Object.assign(h.llmConfig, { provider: 'anthropic', baseUrl: 'https://api.anthropic.com' }), ['vault_read', { path: 'open/a.md' }]);
    await expect(h.llm.chat([], { vaultTools: true, vaultToolsScope: ['notes'] })).rejects.toThrow(ROUTE_CHANGED);
    expect(h.answers).toHaveLength(1);
  });

  it('the flag switched off mid-call, or the Settings model changed under a call on it: refused too', async () => {
    for (const change of [{ mayReadPrivate: false }, { model: 'another-model' }]) {
      const h = harness(LOCAL_MODEL);
      h.script.push(() => Object.assign(h.llmConfig, change), ['vault_read', { path: 'private/p.md' }]);
      await expect(h.llm.chat([], { vaultTools: true, vaultToolsScope: ['notes'] })).rejects.toThrow(ROUTE_CHANGED);
      expect(h.answers.join('\n')).not.toContain(CANARY);
    }
  });

  it('a call on a model of its own is not stopped by a change of the Settings model', async () => {
    const h = harness(LOCAL_MODEL);
    h.script.push(() => Object.assign(h.llmConfig, { model: 'another-model' }), ['vault_read', { path: 'open/a.md' }]);
    await expect(h.llm.chat([], { vaultTools: true, vaultToolsScope: ['notes'], model: 'llama3' })).resolves.toEqual({ text: 'ok' });
  });
});

/**
 * ADR-0141 rule 3 (owner 2026-12-21, "Nachfragen"): a conversation that read *Private* asks before any change outside
 * it, even where the vault set's write rule is `auto` — bound by its caller (`vaultToolsBound`) or by a read earlier in
 * the same request. A change inside *Private* stays unasked.
 */
describe('rule 3: a bound conversation asks before it writes outside Private', () => {
  const write = (path: string): [string, Record<string, unknown>] => ['vault_write', { path, content: 'from the diary', mode: 'create' }];

  it('the caller says the conversation is bound: a write to an Allow folder is asked, and declined writes nothing', async () => {
    const h = harness(LOCAL_MODEL);
    h.script.push(write('open/new.md'), write('private/new.md'));
    await h.llm.chat([], { vaultTools: true, vaultToolsScope: ['notes'], vaultToolsBound: () => true });
    expect(h.asked).toEqual(['open/new.md']);
    expect(h.answers[0]).toMatch(/declined/);
    expect(h.answers[1]).not.toMatch(/^Error/);
  });

  it('a Private read earlier in the same request binds its later writes; an unbound request writes unasked under auto', async () => {
    const h = harness(LOCAL_MODEL);
    h.script.push(write('open/before.md'), ['vault_read', { path: 'private/p.md' }], write('open/after.md'));
    await h.llm.chat([], { vaultTools: true, vaultToolsScope: ['notes'] });
    expect(h.asked).toEqual(['open/after.md']);
    expect(h.answers[0]).not.toMatch(/^Error/);
  });
});
