import { describe, expect, it } from 'vitest';
import type { VaultFileEntry, VaultStatus } from '../ipc-api';
import { vaultAccessOf, type AccessWorkspace } from './access';
import { ToolScope } from './scope';
import type { ToolVault, VaultCallOptions, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';

/**
 * A folder that holds something closed to the mover does not move by a model's tool, a trusted one is asked by name,
 * and the workspace file is changed by no tool. `Clients/Acme` is Private, `Clients/Shut` in `Mixed` is Deny.
 */
const WORKSPACE: AccessWorkspace = {
  active: true,
  pia: { default: 'open', folders: { 'main/Clients/Acme': 'local', 'main/Mixed/Shut': 'none' } },
  sources: [{ name: 'Notes', kind: 'main', vaultId: 'notes' }],
};
const LINKS: Record<string, string> = { 'door': '.drey', 'open/link.md': '.drey/workspace.md', 'open/plain.md': 'Plain/kept.secret.md' };
const FILES = ['Clients/Acme/a.md', 'Clients/open.md', 'Mixed/Shut/s.md', 'Mixed/m.md', 'Plain/p.md', 'Plain/data/dump.sql', 'Plain/kept.secret.md', 'open/plain.md', 'Home/n.md', 'open/link.md', '.drey/workspace.md', 'Home/.drey/workspace.md'];

function harness(): { vault: ToolVault; tools: VaultTools; done: string[]; asked: { args: Record<string, unknown>; reason?: string }[]; links: { written: string[]; failed: { path: string; reason: string }[] } } {
  const done: string[] = [];
  const asked: { args: Record<string, unknown>; reason?: string }[] = [];
  const links = { written: [] as string[], failed: [] as { path: string; reason: string }[] };
  const tree = (folder: string): VaultFileEntry[] => {
    const names = new Set(FILES.filter((f) => folder === '' || f.startsWith(`${folder}/`)).map((f) => f.slice(folder === '' ? 0 : folder.length + 1).split('/')[0]!));
    return [...names]
      .filter((name) => !name.startsWith('.'))
      .map((name) => {
        const relativePath = folder === '' ? name : `${folder}/${name}`;
        return FILES.includes(relativePath) ? { name, relativePath, type: 'file' as const } : { name, relativePath, type: 'directory' as const, children: tree(relativePath) };
      });
  };
  const missing = (): Error => Object.assign(new Error('missing'), { code: 'ENOENT' });
  const vault: ToolVault = {
    listVaults: () => [{ id: 'notes', name: 'Notes', path: '/n', exists: true, active: true } as VaultStatus],
    getActiveVaultId: () => 'notes',
    listFiles: async () => tree(''),
    listMarkdownFiles: async () => FILES,
    readFile: async (p) => (FILES.includes(p) ? { content: 'text\n', modifiedMs: 1 } : Promise.reject(missing())),
    writeFile: async (p) => (done.push(`write ${p}`), 2),
    deleteEntry: async (p) => (done.push(`delete ${p}`), { trashed: true }),
    realPath: async (p) => (LINKS[p] !== undefined ? LINKS[p]! : FILES.some((f) => f === p || f.startsWith(`${p}/`)) ? p : Promise.reject(missing())),
    entryExists: async (p) => LINKS[p] !== undefined || FILES.some((f) => f === p || f.startsWith(`${p}/`)),
  };
  const deps: VaultToolDeps = {
    vault,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: true } }),
    confirmWrite: async () => true,
    approve: async (request) => (asked.push({ args: request.args, ...(request.reason === undefined ? {} : { reason: request.reason }) }), true),
    rename: async (request) => (done.push(`move ${request.fromRel} -> ${request.toRel}`), { path: request.toRel, written: links.written, buffers: [], assets: [], failed: links.failed }),
    announce: () => undefined,
    announceRefresh: () => undefined,
  };
  return { vault, tools: new VaultTools(deps), done, asked, links };
}

const AS = (trusted: boolean, deny: readonly string[] = []): VaultCallOptions => ({ write: 'auto', scope: [], denyList: true, access: vaultAccessOf([{ ...WORKSPACE, deny }], trusted) });
const text = (result: { content: { text: string }[] }): string => result.content.map((block) => block.text).join('\n');

describe('a folder that holds something closed', () => {
  it('is not moved by a reader without the flag, asked or not', async () => {
    const { tools, done, asked } = harness();
    const result = await tools.call('vault_move', { from: 'Clients', to: 'Customers' }, AS(false));
    expect(result.isError).toBe(true);
    expect(text(result)).toContain('"Clients/Acme/" in "Notes" is private');
    expect(done).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('is not moved while a folder in it cannot be read', async () => {
    const { vault, tools, done } = harness();
    const tree = await vault.listFiles();
    tree.find((entry) => entry.name === 'Plain')!.children!.push({ name: 'shut', relativePath: 'Plain/shut', type: 'directory', children: [], unreadable: true });
    vault.listFiles = async () => tree;
    const result = await tools.call('vault_move', { from: 'Plain', to: 'Other' }, AS(false));
    expect(result.isError).toBe(true);
    expect(text(result)).not.toContain('shut');
    expect(done).toEqual([]);
  });

  it('is refused in the same words for a closed file and for a folder the disk refuses', async () => {
    const closed = await harness().tools.call('vault_move', { from: 'Plain', to: 'Other' }, AS(false, ['*.sql']));
    const { vault, tools } = harness();
    const tree = await vault.listFiles();
    tree.find((entry) => entry.name === 'Plain')!.unreadable = true;
    vault.listFiles = async () => tree;
    const unreadable = await tools.call('vault_move', { from: 'Plain', to: 'Other' }, AS(false));
    expect(closed.isError).toBe(true);
    expect(text(unreadable)).toBe(text(closed));
  });

  it('is moved by a trusted model only after a question that names the folder', async () => {
    const { tools, done, asked } = harness();
    await tools.call('vault_move', { from: 'Clients', to: 'Customers' }, AS(true));
    expect(asked).toEqual([{ args: { from: 'Clients', to: 'Customers', vault: 'Notes', private: 'Clients/Acme' }, reason: 'private-read' }]);
    expect(done).toEqual(['move Clients -> Customers']);
  });

  it('is moved by nobody when it holds a Deny folder', async () => {
    const { tools, done } = harness();
    const result = await tools.call('vault_move', { from: 'Mixed', to: 'Other' }, AS(true));
    expect(result.isError).toBe(true);
    expect(done).toEqual([]);
  });

  it('is not moved when it holds a file on the Never read list, and an open folder still is', async () => {
    const { tools, done } = harness();
    const held = await tools.call('vault_move', { from: 'Plain', to: 'Other' }, AS(false, ['*.sql']));
    expect(held.isError).toBe(true);
    expect(done).toEqual([]);
    await tools.call('vault_move', { from: 'Plain', to: 'Other' }, AS(false));
    expect(done).toEqual(['move Plain -> Other']);
  });

  it('names no closed note whose links a move touched', async () => {
    const { tools, links } = harness();
    links.written = ['open/x.md', 'Clients/Acme/a.md'];
    links.failed = [{ path: 'Clients/Acme/b.md', reason: 'locked' }, { path: 'open/y.md', reason: 'locked' }];
    const result = await tools.call('vault_move', { from: 'Plain/p.md', to: 'Plain/q.md' }, AS(false));
    expect(text(result)).toContain('Links updated in 1 note.');
    expect(text(result)).toContain('open/y.md: locked');
    expect(text(result)).not.toContain('Acme');
  });
});

describe('a file on the Never read list', () => {
  const NEVER = ['*.sql', '*.secret.md'];
  it.each([
    ['vault_move', { from: 'Plain/data/dump.sql', to: 'Plain/data/dump.md' }],
    ['vault_move', { from: 'Plain/p.md', to: 'Plain/p.secret.md' }],
    ['vault_move', { from: 'open/plain.md', to: 'open/other.md' }],
    ['vault_write', { path: 'Plain/new.secret.md', content: 'x', mode: 'create' }],
    ['vault_write', { path: 'Plain/kept.secret.md', content: 'x', mode: 'overwrite' }],
    ['vault_write', { path: 'open/plain.md', content: 'x', mode: 'overwrite' }],
    ['vault_edit', { path: 'Plain/kept.secret.md', old_text: 'text', new_text: 'x' }],
    ['vault_delete', { path: 'Plain/data/dump.sql' }],
    ['vault_delete', { path: 'Plain/kept.secret.md' }],
    ['vault_comment_reply', { path: 'Plain/kept.secret.md', id: 'c1', text: 'x' }],
  ])('%s of %j is refused, whatever the reader, and nobody is asked', async (name, args) => {
    for (const trusted of [true, false]) {
      const { tools, done, asked } = harness();
      const result = await tools.call(name, args, AS(trusted, NEVER));
      expect(result.isError).toBe(true);
      expect(text(result)).toContain('Never read');
      expect(done).toEqual([]);
      expect(asked).toEqual([]);
    }
  });

  it('closes the comments of the note, not only its text', async () => {
    const refused = await new ToolScope(harness().vault, AS(true, NEVER)).writeRefusal('notes', 'Plain/kept.secret.md.review.yaml');
    expect(refused).toContain('Never read');
  });
});

describe('the workspace file', () => {
  it.each([
    ['vault_write', { path: '.drey/workspace.md', content: 'x', mode: 'overwrite' }],
    ['vault_edit', { path: '.drey/workspace.md', old_text: 'text', new_text: 'x' }],
    ['vault_move', { from: '.drey/workspace.md', to: 'open/w.md' }],
    ['vault_move', { from: 'Plain/p.md', to: '.drey/workspace.md' }],
    ['vault_move', { from: '.drey', to: 'other' }],
    ['vault_move', { from: 'Plain', to: '.Drey. ' }],
    ['vault_move', { from: 'Home', to: 'Elsewhere' }],
    ['vault_delete', { path: '.drey/workspace.md' }],
    ['vault_delete', { path: 'Home/.drey/workspace.md' }],
    ['vault_write', { path: 'open/link.md', content: 'x', mode: 'overwrite' }],
    ['vault_write', { path: 'door/workspace.md', content: 'x', mode: 'create' }],
  ])('%s of %j is refused for every caller', async (name, args) => {
    for (const options of [AS(true), { write: 'auto' } as VaultCallOptions, undefined]) {
      const { tools, done, asked } = harness();
      const result = await tools.call(name, args, options);
      expect(result.isError).toBe(true);
      expect(text(result)).toContain('workspace');
      expect(done).toEqual([]);
      expect(asked).toEqual([]);
    }
  });
});
