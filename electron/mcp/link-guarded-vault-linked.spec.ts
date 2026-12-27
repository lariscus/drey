import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VaultTools, type VaultToolDeps } from '../../shared/vault-tools';

/** Stand-ins for the Electron APIs the manager touches. */
const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { VaultManager } from '../vault-manager';
import { LinkGuardedVault } from './link-guarded-vault';

let tmp = '';

const textOf = (result: { content: { text: string }[] }): string => result.content.map((c) => c.text).join('\n');

/**
 * D-337: a real vault whose `notes/key.md` is a second name (a hard link) of a secret outside it, the
 * tools over the guard as in main. A symlink would be judged by its target (D-199); a hard link has none.
 */
function bench(): { tools: VaultTools; manager: VaultManager; vault: string } {
  const vault = path.join(tmp, 'vault');
  fs.mkdirSync(path.join(vault, 'notes'), { recursive: true });
  fs.writeFileSync(path.join(tmp, '.env'), 'TOKEN=hunter2\n');
  fs.linkSync(path.join(tmp, '.env'), path.join(vault, 'notes', 'key.md'));
  fs.writeFileSync(path.join(vault, 'notes', 'topic.md'), '# Topic\n');
  fs.writeFileSync(
    path.join(electronMock.userData, 'vault-config.json'),
    JSON.stringify({ version: 2, vaults: [{ id: 'v', name: 'Notes', path: vault }], activeVaultId: 'v' }),
  );
  const manager = new VaultManager();
  const guard = new LinkGuardedVault(manager);
  const deps: VaultToolDeps = {
    vault: guard,
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } }),
    confirmWrite: async () => true,
    approve: async () => true,
    rename: (request, mayTravel) => guard.rename(request, mayTravel),
    announce: () => undefined,
    announceRefresh: () => undefined,
  };
  return { tools: new VaultTools(deps), manager, vault };
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-hardlink-'));
  electronMock.userData = path.join(tmp, 'user-data');
  fs.mkdirSync(electronMock.userData);
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('the vault tools in main and a hard link (D-337)', () => {
  it('refuses vault_read of a file with a second name, with the reason and without the text', async () => {
    const { tools } = bench();
    const result = await tools.call('vault_read', { path: 'notes/key.md' }, { write: 'off', denyList: true });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('notes/key.md is not read: it has more than one name on disk (a hard link)');
    expect(textOf(result)).not.toContain('hunter2');
  });

  it('reads no bytes of one, and replaces bytes only over those that were read', async () => {
    const { manager, vault } = bench();
    const guard = new LinkGuardedVault(manager);
    const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
    const topic = (): string => fs.readFileSync(path.join(vault, 'notes', 'topic.md'), 'utf8');
    await expect(guard.readBytes('notes/key.md', 'v', 100)).rejects.toThrow('more than one name on disk');
    const read = await guard.readBytes('notes/topic.md', 'v', 100);
    await expect(guard.replaceBytes('notes/topic.md', 'v', bytes('new'), bytes('another'))).rejects.toThrow();
    expect(topic()).toBe('# Topic\n');
    await guard.replaceBytes('notes/topic.md', 'v', bytes('new'), read!);
    expect(topic()).toBe('new');
    await expect(guard.replaceBytes('../.env', 'v', bytes('new'), bytes('TOKEN=hunter2\n'))).rejects.toThrow();
    expect(fs.readFileSync(path.join(tmp, '.env'), 'utf8')).toBe('TOKEN=hunter2\n');
  });

  it("leaves the owner's own read alone: his editor opens any file", async () => {
    const { manager } = bench();
    expect((await manager.readFile('notes/key.md')).content).toBe('TOKEN=hunter2\n');
    await expect(manager.readFile('notes/key.md', undefined, { singleLink: true })).rejects.toThrow('more than one name on disk');
  });

  it('still moves the file: it is there, only its text is never handed to a model', async () => {
    const { tools, vault } = bench();
    const result = await tools.call('vault_move', { from: 'notes/key.md', to: 'notes/moved.md' }, { write: 'auto' });
    expect(result.isError ?? false).toBe(false);
    expect(fs.existsSync(path.join(vault, 'notes', 'moved.md'))).toBe(true);
  });

  it('tells a linked file for ADR-0141 rule 3: a second name is linked, one name, a folder or a missing file not', async () => {
    const { manager } = bench();
    const guard = new LinkGuardedVault(manager);
    expect(await guard.linked('notes/key.md', 'v')).toBe(true);
    expect(await guard.linked('notes/topic.md', 'v')).toBe(false);
    expect(await guard.linked('notes', 'v')).toBe(false);
    expect(await guard.linked('notes/gone.md', 'v')).toBe(false);
    expect(await guard.linked('../.env', 'v')).toBe(false);
  });
});
