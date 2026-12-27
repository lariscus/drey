import { describe, expect, it } from 'vitest';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { AskRequest } from '../shared/ask';
import type { AppConfig } from '../../../shared/app-config';
import type { ChatMessage, LlmCapabilities, ToolSpec } from '../../../shared/llm';
import type { AccessWorkspace } from '../../../shared/vault-tools';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';

/**
 * What a turn is given to work with: a reply in a comment thread and a review pass answer for one note, so they get
 * that note and nothing beside it, in a workspace as outside one; and the prompt names external tools only as far as
 * the host offers them for this call.
 */
const VAULTS = [
  { id: 'v1', name: 'Home', active: true },
  { id: 'v2', name: 'Repository', active: false },
] as const;
const WORKSPACES: AccessWorkspace[] = [
  {
    active: true,
    pia: { default: 'open', folders: { 'main/private': 'local' } },
    sources: [
      { name: 'Home', kind: 'main', vaultId: 'v1' },
      { name: 'Repository', kind: 'repo', vaultId: 'v2' },
    ],
  },
];
const CAPS: LlmCapabilities = { tools: true, streaming: false, sessions: false, modelListing: false, imageAttachments: false };
const NOTE = { path: 'concepts/csv.md', body: '# CSV\n', vaultId: 'v1' };
const spec = (name: string): ToolSpec => ({ name, description: name, parameters: { type: 'object', properties: {} } });

function harness(over: { workspaces?: AccessWorkspace[]; tools?: Partial<AppConfig['tools']>; offered?: readonly string[]; ports?: Partial<ChatEnginePorts>; onAsked?: () => void } = {}) {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const calls: Array<{ prompt: string; options: Record<string, unknown> }> = [];
  const config: AppConfig = {
    ...DEFAULT_APP_CONFIG,
    llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'openai-compat', model: 'm1' },
    tools: { ...DEFAULT_APP_CONFIG.tools, tasks: { enabled: true }, templates: { enabled: true, write: 'confirm' }, ...over.tools },
  };
  const ports: ChatEnginePorts = {
    readVaultText: async () => null,
    listVaults: async () => VAULTS,
    ...(over.workspaces === undefined ? {} : { workspaces: async () => over.workspaces! }),
    activeVaultId: async () => 'v1',
    resolveAssetPath: () => null,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => ({ spec: spec('tasks_list'), run: async () => '', query: async () => [] }),
    templateTools: () => ({ specs: [spec('template_list')], names: new Set(['template_list']), run: async () => '' }),
    companion: () => ({
      layers: async () => [{ id: 'identity', group: 'identity' as const, text: '## Who Pia is' }],
      propose: async () => ({ ok: true as const }),
      tools: [spec('journal_read')],
      call: async () => '',
      readOnlyPaths: () => [],
    }),
    ...(over.offered === undefined ? {} : { toolSpecs: () => over.offered!.map(spec) }),
    ...over.ports,
  };
  const engine = new ChatEngine(
    store,
    () => config,
    async (messages: readonly ChatMessage[], options) => {
      over.onAsked?.();
      calls.push({ prompt: String(messages[0]?.content), options: (options ?? {}) as Record<string, unknown> });
      return { text: 'Answer.' };
    },
    () => CAPS,
    ports,
  );
  const ask = async (request: Partial<AskRequest>) => {
    await engine.ask({ question: 'q', note: NOTE, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: [], web: false, ...request });
    return calls.at(-1)!;
  };
  return { ask };
}

const toolsOf = (options: Record<string, unknown>): string[] => ((options['tools'] ?? []) as ToolSpec[]).map((tool) => tool.name);

describe('a run that answers for one note', () => {
  it.each([
    ['a reply in a thread, in a workspace', { reply: 'In the thread.' }, WORKSPACES],
    ['a review pass, in a workspace', { review: 'Check it.' }, WORKSPACES],
    ['a reply in a thread, without one', { reply: 'In the thread.' }, undefined],
    ['a review pass, without one', { review: 'Check it.' }, undefined],
  ] as const)('%s, gets the note and no other way into a vault', async (_case, request, workspaces) => {
    const { options, prompt } = await harness(workspaces === undefined ? {} : { workspaces }).ask(request);
    expect(options).toMatchObject({ vaultTools: true, vaultToolsScope: [], vaultToolsFiles: [{ vaultId: 'v1', path: NOTE.path }] });
    expect(options['repoTools']).toBeUndefined();
    expect(options['toolGroups']).toBeUndefined();
    expect(toolsOf(options)).toEqual([]);
    // A reply in a thread is the companion's; a review pass is the reviewer's own.
    expect(prompt.includes('## Who Pia is')).toBe('reply' in request);
    expect(prompt).not.toContain('Repository');
    expect(prompt).not.toMatch(/tasks_list|template_list|journal_read|vault_search|vault_list/);
    expect(prompt).toContain('The web: ');
  });

  it('a question in the same workspace reaches every vault a right names', async () => {
    const { options } = await harness({ workspaces: WORKSPACES }).ask({});
    expect(options).toMatchObject({ vaultTools: true, vaultToolsScope: ['v1', 'v2'], repoTools: true });
    expect(toolsOf(options)).toEqual(expect.arrayContaining(['tasks_list', 'template_list', 'journal_read']));
  });
});

describe('a turn while another project is opened', () => {
  it('files what it keeps beside the chat under the project it was asked in', async () => {
    let front = 'v1';
    const filed: string[] = [];
    const file = async (vaultId: string): Promise<void> => void filed.push(vaultId);
    const ports: Partial<ChatEnginePorts> = { activeVaultId: async () => front, manifests: { append: file }, seenDocuments: { read: async () => null, write: file } };
    const { ask } = harness({ workspaces: WORKSPACES, ports, onAsked: () => (front = 'v2') });
    await ask({});
    expect(front).toBe('v2');
    expect(filed).toEqual(['v1', 'v1']);
  });

  it('gets no template of the other project', async () => {
    let front = 'v1';
    const listVaults = async () => ['v1', 'v2'].map((id) => ({ id, name: id, path: `E:/${id}`, exists: true, active: id === front }));
    const { options } = await harness({ workspaces: WORKSPACES, ports: { listVaults, vaultInFront: async () => front } }).ask({});
    const call = options['onToolCall'] as (name: string, argsJson: string) => Promise<string>;
    expect(await call('template_list', '{}')).toBe('');
    front = 'v2';
    expect(await call('template_list', '{}')).toContain('another project was opened');
  });
});

describe('the external tools a prompt names', () => {
  const server = { id: 's', name: 'Tickets', enabled: true, transport: 'stdio' as const, command: 'x', args: [] };
  const tools = { webFetch: { enabled: true, approval: 'ask' as const, searchForms: false }, webSearch: { ...DEFAULT_APP_CONFIG.tools.webSearch, enabled: false }, servers: [server as never] };

  it('leave out a server that is enabled and offers nothing, because it is not connected', async () => {
    const { prompt } = await harness({ tools, offered: ['vault_read', 'web_fetch'] }).ask({ web: true });
    expect(prompt).toContain('web_fetch');
    expect(prompt).not.toContain('mcp__');
  });

  it('name a server whose tools the call has', async () => {
    const { prompt } = await harness({ tools, offered: ['vault_read', 'web_fetch', 'mcp__tickets__list'] }).ask({ web: true });
    expect(prompt).toContain('mcp__');
  });

  it.each([{ reply: 'In the thread.' }, { review: 'Check it.' }])('send a reply and a review pass to the chat for the web', async (request) => {
    const { prompt } = await harness({ tools }).ask(request);
    expect(prompt).toContain('The web: not part of a comment thread or a review.');
  });

  it('are none when the call has none of them', async () => {
    const { prompt } = await harness({ tools, offered: ['vault_read'] }).ask({ web: true });
    expect(prompt).not.toMatch(/web_fetch|web_search|mcp__/);
  });
});
