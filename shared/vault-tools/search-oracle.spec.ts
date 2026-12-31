import { describe, expect, it } from 'vitest';
import type { VaultFileEntry, VaultStatus } from '../ipc-api';
import { vaultAccessOf, type AccessWorkspace } from './access';
import type { ToolVault, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';

/** No answer of a search or a listing may tell whether its words or its pattern fit something closed. */
const WORKSPACE: AccessWorkspace = { active: true, pia: { default: 'open', folders: { 'main/private': 'local' } }, sources: [{ name: 'Notes', kind: 'main', vaultId: 'notes' }] };
const FILES = ['open/a.md', 'private/salary.md', 'open/j/bonus.md'];

/** `open/j` leads into `private/`. The tag index answers with `hits`; `today` were changed now, the others long ago. */
function ask(hits: readonly string[], name: string, args: Record<string, unknown>, unread: readonly string[] = [], today: readonly string[] = []): Promise<string> {
  const real = (path: string): string => (path.startsWith('open/j') ? path.replace('open/j', 'private/j') : path);
  const vault = {
    listVaults: () => [{ id: 'notes', name: 'Notes', path: '/n', exists: true, active: true } as VaultStatus, { id: 'stale', name: 'Elsewhere', path: '/e', exists: false, active: false } as VaultStatus],
    getActiveVaultId: () => 'notes',
    listFiles: async () => [
      ...FILES.map((path): VaultFileEntry => ({ name: path.split('/').pop()!, relativePath: path, type: 'file' })),
      ...unread.map((path): VaultFileEntry => ({ name: path.split('/').pop()!, relativePath: path, type: 'directory', children: [], unreadable: true })),
    ],
    searchableNotes: async () => ({ paths: FILES, unread }),
    listMarkdownFiles: async () => FILES,
    listMarkdownStats: async () => FILES.map((path) => ({ path, mtimeMs: today.includes(path) ? Date.now() : 0, size: 1 })),
    readFile: async () => ({ content: '', modifiedMs: 1 }),
    realPath: async (path: string) => real(path),
    realPaths: async (paths: readonly string[]) => paths.map(real),
  } as unknown as ToolVault;
  const provider = { unread: async () => unread.map((path) => ({ vaultId: 'notes', path })), search: async () => hits.map((path) => ({ path, line: 1, heading: 'H', text: 'salary', snippet: 'salary' })) };
  const deps = { vault, getSearchProvider: () => provider, getTaskProvider: () => null, getConfig: () => ({ mcp: { yolo: false } }) } as unknown as VaultToolDeps;
  return new VaultTools(deps).call(name, args, { access: vaultAccessOf([WORKSPACE], false)!, scope: ['notes'] }).then((result) => result.content[0]!.text);
}

describe('a vault search says nothing about what is closed', () => {
  it('by tag: a closed note that matches reads like none', async () => {
    const none = await ask([], 'vault_search', { tags: ['x'], query: 'salary' });
    expect(none).toContain('private/');
    expect(await ask(['private/salary.md'], 'vault_search', { tags: ['x'], query: 'salary' })).toBe(none);
  });

  it('by a line on what could not be read: a closed folder or a gone vault nobody names is not in it', async () => {
    const quiet = await ask([], 'vault_search', { query: 'x' });
    expect(await ask([], 'vault_search', { query: 'x' }, ['private/shut', 'private', 'chats/2026'])).toBe(quiet);
    expect(await ask([], 'vault_search', { tags: ['x'] }, ['private/shut'])).toBe(await ask([], 'vault_search', { tags: ['x'] }));
    expect(await ask([], 'vault_list', {}, ['private/shut'])).toBe(await ask([], 'vault_list', {}));
    expect(await ask([], 'vault_search', { query: 'x' }, ['open/shut'])).toContain('1 folder or note could not be read');
    expect(quiet).not.toContain('Elsewhere');
  });

  it('by day: a change of only a closed file, or of one behind a link into a closed folder, reads like none', async () => {
    const [none, closed, linked, open] = await Promise.all([[], ['private/salary.md'], ['open/j/bonus.md'], ['open/a.md']].map((today) => ask([], 'vault_list', { changed_since: '2026-01-01' }, [], today)));
    expect(none).toContain('private/');
    expect(closed).toBe(none);
    expect(linked).toBe(none);
    expect(open).toMatch(/open\/a\.md \(changed \d{4}-\d\d-\d\d\)/);
  });

  it('by name: a pattern that fits only a closed file, or one behind a link into a closed folder, reads like one that fits none', async () => {
    const [none, closed, linked] = await Promise.all(['nothing', 'salary', 'bonus'].map(async (word) => (await ask([], 'vault_list', { glob: `**/${word}.md` })).replace(word, 'X')));
    expect(none).toContain('private/');
    expect(closed).toBe(none);
    expect(linked).toBe(none);
  });
});
