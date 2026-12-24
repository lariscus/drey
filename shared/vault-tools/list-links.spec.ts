import { describe, expect, it } from 'vitest';
import type { VaultFileEntry, VaultStatus } from '../ipc-api';
import { vaultAccessOf, type AccessWorkspace } from './access';
import type { ToolVault, VaultCallOptions, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';

/**
 * Milestone 937, review round 3 (M-c): a listing judges links by where they lie without a
 * realpath per file. An entry the listing marks as a link (`link`, a symlink or a junction) is resolved itself; every
 * other file is placed by its folder, each distinct folder resolved once, in one batch (`realPaths`: the root once).
 * A listing too long to show is summarised and resolves only the files it names.
 */
const WORKSPACE: AccessWorkspace = { active: true, pia: { default: 'open', folders: { 'main/private': 'local' } }, sources: [{ name: 'Notes', kind: 'main', vaultId: 'notes' }] };

function harness(entries: readonly VaultFileEntry[], real: (path: string) => string | null) {
  const resolved: string[] = [];
  const vault: ToolVault = {
    listVaults: () => [{ id: 'notes', name: 'Notes', path: '/n', exists: true, active: true } as VaultStatus],
    getActiveVaultId: () => 'notes',
    listFiles: async () => [...entries],
    listMarkdownFiles: async () => entries.map((entry) => entry.relativePath),
    readFile: async () => ({ content: '', modifiedMs: 1 }),
    writeFile: async () => 1,
    deleteEntry: async () => ({ trashed: false }),
    realPath: async (path) => (resolved.push(path), real(path)),
    entryExists: async () => false,
    realPaths: async (paths) => (resolved.push(...paths), paths.map(real)),
  };
  const deps = { vault, getSearchProvider: () => null, getTaskProvider: () => null, getConfig: () => ({ mcp: { yolo: false } }) } as unknown as VaultToolDeps;
  return { tools: new VaultTools(deps), resolved };
}

const file = (relativePath: string, link = false): VaultFileEntry => ({ name: relativePath.split('/').pop()!, relativePath, type: 'file', ...(link ? { link: true } : {}) });
// The crew's access: Allow open, Local only closed — a model outside this computer that needs no request.
const HOSTED: VaultCallOptions = { access: vaultAccessOf([WORKSPACE], false)!, scope: ['notes'] };

describe('M-c: a listing resolves links, not every file', () => {
  it('150 files in 3 folders resolve 3 folders; a linked entry is resolved itself and held back', async () => {
    const entries = [...['a', 'b', 'c'].flatMap((dir) => Array.from({ length: 50 }, (_, i) => file(`${dir}/n${i}.md`))), file('a/link.md', true)];
    const h = harness(entries, (path) => (path === 'a/link.md' ? 'private/p.md' : path));
    const text = (await h.tools.call('vault_list', {}, HOSTED)).content[0]!.text;
    expect(text).not.toContain('a/link.md');
    expect(text).toContain('c/n49.md');
    expect(new Set(h.resolved)).toEqual(new Set(['a', 'b', 'c', 'a/link.md']));
  });

  it('a folder that is a junction into a closed folder holds back every file in it', async () => {
    const h = harness([file('open/a.md'), file('open/j/x.md'), file('open/j/y.md')], (path) => (path === 'open/j' ? 'private/j' : path));
    const text = (await h.tools.call('vault_list', {}, HOSTED)).content[0]!.text;
    expect(text).toContain('open/a.md');
    expect(text).not.toContain('open/j/');
  });

  it('a summarised listing resolves only the files it names', async () => {
    const entries = [file('top.md'), ...Array.from({ length: 250 }, (_, i) => file(`deep/n${i}.md`))];
    const h = harness(entries, (path) => path);
    const text = (await h.tools.call('vault_list', {}, HOSTED)).content[0]!.text;
    expect(text).toContain('deep/ (250 files)');
    expect(h.resolved).toEqual([]);
  });
});
