import { answerText } from '../../shared/llm';
import { describe, expect, it } from 'vitest';
import { NO_LINKS } from '../../shared/no-links.fixture';
import { vaultAccessOf, VaultTools, type AccessWorkspace, type ToolVault, type VaultToolDeps } from '../../shared/vault-tools';
import { defaultToolsConfig } from '../../shared/app-config';
import { callTools, type ChatOptions, type ToolDeps } from './call-tools';

/** A call with an explicitly empty scope: its files are all it has, whatever vaults the reader's rights name. */
const FILES: Record<string, Record<string, string>> = {
  v1: { 'concepts/csv.md': 'the note', 'other.md': 'another note', 'private/health.md': 'the private note' },
  v2: { 'readme.md': 'the other vault' },
};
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

function toolsOf(options: ChatOptions, readsPrivate = false) {
  const vault = {
    ...NO_LINKS,
    listVaults: () => Object.keys(FILES).map((id) => ({ id, name: id, exists: true })),
    getActiveVaultId: () => 'v1',
    getActiveVaultPath: () => 'v1',
    readFile: async (path: string, vaultId: string) => {
      const content = FILES[vaultId]?.[path];
      return content === undefined ? Promise.reject(new Error('ENOENT')) : { content, modifiedMs: 1 };
    },
    listFiles: async (vaultId: string) => Object.keys(FILES[vaultId] ?? {}),
  } as unknown as ToolVault;
  const deps = {
    vault,
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } }),
    confirmWrite: async () => false,
    approve: async () => false,
    announce: () => undefined,
    announceRefresh: () => undefined,
  } as unknown as VaultToolDeps;
  return callTools(
    {
      appConfig: { get: () => ({ llm: { provider: 'lm-studio', model: '', contextWindows: {} }, assistant: { name: '' }, tools: defaultToolsConfig() }) },
      vaultManager: vault,
      vaultTools: new VaultTools(deps),
      readPoint: { access: (mayRead: boolean) => vaultAccessOf(WORKSPACES, mayRead) },
    } as unknown as ToolDeps,
    options,
    { companion: { readOnlyPaths: () => [] }, reader: { readsPrivate } },
  );
}

const read = (tools: ReturnType<typeof toolsOf>, path: string, vault: string): Promise<string> => tools.run!('vault_read', JSON.stringify({ path, vault })).then(answerText);

describe('a call whose scope is empty, in a workspace', () => {
  it('reads its file and nothing else of any vault', async () => {
    const tools = toolsOf({ vaultTools: true, vaultToolsScope: [], vaultToolsFiles: [{ vaultId: 'v1', path: 'concepts/csv.md' }] });
    expect(await read(tools, 'concepts/csv.md', 'v1')).toContain('the note');
    expect(await read(tools, 'other.md', 'v1')).toMatch(/^Error: only concepts\/csv\.md can be read/);
    expect(await read(tools, 'readme.md', 'v2')).toMatch(/^Error: only concepts\/csv\.md can be read/);
    expect(tools.merged.map((tool) => tool.name)).not.toContain('vault_search');
  });

  it('still judges its file by the rights: one in a Private folder is closed to a reader without the flag', async () => {
    const options = { vaultTools: true, vaultToolsScope: [], vaultToolsFiles: [{ vaultId: 'v1', path: 'private/health.md' }] };
    expect(await read(toolsOf(options), 'private/health.md', 'v1')).toMatch(/^Error:/);
    expect(await read(toolsOf(options, true), 'private/health.md', 'v1')).toContain('the private note');
  });

  it('with no scope named, or one that names a vault, reaches what the rights name', async () => {
    for (const options of [{ vaultTools: true }, { vaultTools: true, vaultToolsScope: ['v1'] }]) {
      expect(await read(toolsOf(options), 'readme.md', 'v2')).toContain('the other vault');
    }
  });
});
