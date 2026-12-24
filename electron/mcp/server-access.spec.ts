import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { VaultFileEntry, VaultStatus } from '../../shared/ipc-api';
import type { SdkTaskRecord } from '../../shared/plugin-api';
import type { FolderWorkspace } from '../../shared/vault-tools';
import { ReadPoint } from '../access/read-point';
import { ForeignReads, createVaultMcpServer } from './server';
import { VaultTools, type VaultToolDeps } from './vault-tools';
import { NO_LINKS } from '../../shared/no-links.fixture';

/**
 * Milestone 937, C1 (owner, 2026-12-20): a program connected to Drey's MCP server (Claude
 * Desktop, Claude Code, Cursor) is never a model on this computer — it neither reads, searches nor lists a *Local only*
 * or a *Deny* folder, nor a secret the read deny list holds back. *Allow* and *On request* stay readable for it, as
 * before (a program the owner connected himself, read like a crew run).
 */

const LOCAL_CANARY = 'CANARY-MCP-LOCAL-71c4';
const DENY_CANARY = 'CANARY-MCP-DENY-71c4';
const SECRET_CANARY = 'CANARY-MCP-SECRET-71c4';
const NOTES: Record<string, string> = {
  'private/diary.md': `# Diary\n${LOCAL_CANARY}`,
  'closed/plan.md': `# Plan\n${DENY_CANARY}`,
  'open/a.md': '# Open\nan ordinary note',
  'asked/b.md': '# Asked\non request',
  'open/.env': `TOKEN=${SECRET_CANARY}`,
};
/** H1 (round 3): one task per note — the task list is read like the notes it comes from. */
const TASKS = (['private/diary.md', 'closed/plan.md', 'open/a.md'] as const).map(
  (path): SdkTaskRecord => ({ path, vaultId: 'notes', line: 2, text: `task in ${path} ${path === 'private/diary.md' ? LOCAL_CANARY : path === 'closed/plan.md' ? DENY_CANARY : 'plain'}`, done: false, kind: 'checkbox', heading: null, tags: [], due: null, priority: null }) as SdkTaskRecord,
);
/** H1: the comments of the Local only note carry the canary too. */
const SIDECAR = ['mrsf_version: "1.0"', 'document: private/diary.md', 'comments:', '  - id: c1', '    author: Owner', "    timestamp: '2026-12-20T10:00:00+01:00'", `    text: ${LOCAL_CANARY}`, '    resolved: false', ''].join('\n');

const WORKSPACE: FolderWorkspace = {
  id: 'n',
  name: 'Notes',
  active: true,
  pia: { default: 'open', folders: { 'main/private': 'local', 'main/closed': 'none', 'main/asked': 'ask' } },
  sources: [{ name: 'Notes', kind: 'main', vaultId: 'notes' }],
};

function vaultTools(over: Partial<VaultToolDeps> = {}): VaultTools {
  const files = Object.keys(NOTES);
  const deps: VaultToolDeps = {
    vault: {
      listVaults: () => [{ id: 'notes', name: 'Notes', path: '/n', exists: true, active: true } as VaultStatus],
      getActiveVaultId: () => 'notes',
      listFiles: async () => files.map((p): VaultFileEntry => ({ name: p, relativePath: p, type: 'file' })),
      listMarkdownFiles: async () => files.filter((p) => p.endsWith('.md')),
      readFile: async (p) => {
        const content = NOTES[p.replace(/\\/g, '/')];
        if (content === undefined) {
          throw new Error('missing');
        }
        return { content, modifiedMs: 1 };
      },
      writeFile: async () => 1,
      deleteEntry: async () => ({ trashed: false }),
      ...NO_LINKS,
      readReviewSidecar: async (p) => (p === 'private/diary.md' ? SIDECAR : null),
      changeReviewSidecar: async () => undefined,
    },
    getSearchProvider: () => ({
      search: async () =>
        files.filter((p) => p.endsWith('.md')).map((p) => ({ path: p, line: 2, heading: p, snippet: NOTES[p]!, text: NOTES[p]!, tags: [] })),
    }) as unknown as ReturnType<NonNullable<VaultToolDeps['getSearchProvider']>>,
    getTaskProvider: () => ({ query: async () => TASKS, setDone: async () => true }) as unknown as ReturnType<VaultToolDeps['getTaskProvider']>,
    getConfig: () => ({ mcp: { yolo: false } }),
    confirmWrite: async () => true,
    approve: async () => true,
    rename: async (request) => ({ path: request.toRel, written: [], buffers: [], assets: [], failed: [] }),
    announce: () => undefined,
    announceRefresh: () => undefined,
    ...over,
  };
  return new VaultTools(deps);
}

async function connected(workspace = WORKSPACE, tools = vaultTools(), reads = new ForeignReads()): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createVaultMcpServer(tools, '9.9.9', undefined, () => new ReadPoint({ workspaces: () => [workspace], repositories: { isEnabled: () => false, state: () => { throw new Error('unused'); } }, connection: () => ({}) }).mcpCallOptions(), reads).connect(serverSide);
  const client = new Client({ name: 'spec', version: '1' }, { capabilities: {} });
  await client.connect(clientSide);
  return client;
}

async function textOf(client: Client, name: string, args: Record<string, unknown>): Promise<string> {
  const result = await client.callTool({ name, arguments: args });
  return (result.content as { text: string }[]).map((c) => c.text).join('\n');
}

describe('a program on the MCP server reads no Local only or Deny folder (C1)', () => {
  it('vault_read of a Local only, a Deny note and a secret is refused; an Allow and an On request note read', async () => {
    const client = await connected();
    for (const path of ['private/diary.md', 'closed/plan.md', 'open/.env']) {
      const text = await textOf(client, 'vault_read', { path });
      expect(text).not.toContain(LOCAL_CANARY);
      expect(text).not.toContain(DENY_CANARY);
      expect(text).not.toContain(SECRET_CANARY);
    }
    expect(await textOf(client, 'vault_read', { path: 'open/a.md' })).toContain('an ordinary note');
    expect(await textOf(client, 'vault_read', { path: 'asked/b.md' })).toContain('on request');
  });

  it('vault_search shows no section of a closed folder, by text or by tag', async () => {
    const client = await connected();
    for (const args of [{ query: 'CANARY' }, { tags: ['x'] }]) {
      const text = await textOf(client, 'vault_search', args);
      expect(text).not.toContain(LOCAL_CANARY);
      expect(text).not.toContain(DENY_CANARY);
      expect(text).not.toContain('diary');
    }
    expect(await textOf(client, 'vault_search', { tags: ['x'] })).toContain('open/a.md');
  });

  it('vault_list names no file of a closed folder and no secret', async () => {
    const text = await textOf(await connected(), 'vault_list', { headings: true });
    expect(text).toContain('open/a.md');
    expect(text).not.toContain('diary');
    expect(text).not.toContain('plan.md');
    expect(text).not.toContain('.env');
  });
});

describe('text from others, read by a connected program (ADR-0152)', () => {
  it('has the change of any program asked from then on, although programs may write unasked; a mark is not told to it', async () => {
    const asked: unknown[] = [];
    const tools = vaultTools({ getConfig: () => ({ mcp: { yolo: true } }), confirmWrite: async ({ path, foreign }) => (asked.push([path, foreign]), false) });
    const marked = { ...WORKSPACE, foreign: ['main/open'] };
    const reads = new ForeignReads();
    const [one, other] = [await connected(marked, tools, reads), await connected(marked, tools, reads)];
    const write = { path: 'asked/new.md', content: 'x', mode: 'create' };
    expect(await textOf(other, 'vault_write', write)).not.toMatch(/^Error: /);
    expect(Object.keys(await one.callTool({ name: 'vault_read', arguments: { path: 'open/a.md' } }))).toEqual(['content']);
    expect(await textOf(other, 'vault_write', write)).toMatch(/^Error: /);
    expect(asked).toEqual([['asked/new.md', ['Notes/open']]]);
  });
});

describe('H1 (round 3): the task list, the comments and a move hold the same gate on the MCP server', () => {
  it('tasks_list names no task of a Local only or a Deny folder; an Allow note’s task is listed', async () => {
    const text = await textOf(await connected(), 'tasks_list', {});
    expect(text).not.toContain(LOCAL_CANARY);
    expect(text).not.toContain(DENY_CANARY);
    expect(text).not.toContain('diary');
    expect(text).toContain('open/a.md');
  });

  it('vault_comments, vault_comment_add and vault_move of a Local only note are refused', async () => {
    const client = await connected();
    expect(await textOf(client, 'vault_comments', { path: 'private/diary.md' })).not.toContain(LOCAL_CANARY);
    expect(await textOf(client, 'vault_comment_add', { path: 'private/diary.md', anchor: 'Diary', text: 'hi' })).toMatch(/^Error: /);
    expect(await textOf(client, 'vault_move', { from: 'private/diary.md', to: 'open/diary.md' })).toMatch(/^Error: /);
  });
});
