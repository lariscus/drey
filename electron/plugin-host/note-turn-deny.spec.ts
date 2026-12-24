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

import { assistantVaultOptions } from './plugin-context';
import { LinkGuardedVault } from '../mcp';
import { VaultManager } from '../vault-manager';

let tmp = '';

/** D-199 (closed in req-817): the note turn's door over Drey's real vault manager and the real file system. */
function noteTurn(): { tools: VaultTools; vault: string; outside: string } {
  const vault = path.join(tmp, 'vault');
  const outside = path.join(tmp, 'keys');
  fs.mkdirSync(path.join(vault, 'notes'), { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(vault, '.env'), 'API_KEY=secret');
  fs.writeFileSync(path.join(vault, 'notes', 'topic.md'), '# Topic');
  fs.writeFileSync(path.join(outside, 'service.txt'), 'the key outside');
  fs.symlinkSync(outside, path.join(vault, 'notes', 'linked'), 'junction');
  fs.writeFileSync(
    path.join(electronMock.userData, 'vault-config.json'),
    JSON.stringify({ version: 2, vaults: [{ id: 'v', name: 'Notes', path: vault }], activeVaultId: 'v' }),
  );
  const deps: VaultToolDeps = {
    vault: new LinkGuardedVault(new VaultManager()),
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } }),
    confirmWrite: async () => true,
    approve: async () => true,
    rename: async (request) => ({ path: request.toRel, written: [], buffers: [], assets: [], failed: [] }),
    announce: () => undefined,
    announceRefresh: () => undefined,
  };
  return { tools: new VaultTools(deps), vault, outside };
}

const textOf = (result: { content: { text: string }[] }): string => result.content.map((c) => c.text).join('\n');

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-deny-'));
  electronMock.userData = path.join(tmp, 'user-data');
  fs.mkdirSync(electronMock.userData);
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('D-199 — the deny list on the note turn, a link judged by its target', () => {
  it('refuses .env by the deny list', async () => {
    const { tools } = noteTurn();
    const result = await tools.call('vault_read', { path: '.env' }, assistantVaultOptions(undefined, 'confirm'));
    expect(result.isError).toBe(true);
    expect(textOf(result)).not.toContain('API_KEY');
  });

  it('refuses a file reached through a link that leads outside the vault', async () => {
    const { tools } = noteTurn();
    const result = await tools.call('vault_read', { path: 'notes/linked/service.txt' }, assistantVaultOptions(undefined, 'confirm'));
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/outside its folder/);
    expect(textOf(result)).not.toContain('the key outside');
  });

  it('still reads an ordinary note', async () => {
    const { tools } = noteTurn();
    const result = await tools.call('vault_read', { path: 'notes/topic.md' }, assistantVaultOptions(undefined, 'confirm'));
    expect(textOf(result)).toContain('# Topic');
  });

  it('gives the manager the real place of a file, null outside the vault', async () => {
    noteTurn();
    const manager = new VaultManager();
    await expect(manager.realPath('notes/topic.md', 'v')).resolves.toBe('notes/topic.md');
    await expect(manager.realPath('notes/linked/service.txt', 'v')).resolves.toBeNull();
  });
});
