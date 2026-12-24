import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { vaultAccessOf, VaultTools, type VaultCallOptions, type VaultToolDeps } from '../../shared/vault-tools';
import { LinkedVault, SECRET } from '../../shared/linked-vault.fixture';

const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { VaultManager } from '../vault-manager';
import { LinkGuardedVault } from './link-guarded-vault';

/** The cases of the worker's vault tools (`vault-links.spec.ts` of the engine) over Drey's own tools. */
describe("Drey's vault tools through a link", () => {
  let vault: LinkedVault;
  let tools: VaultTools;
  let options: VaultCallOptions;

  beforeEach(async () => {
    vault = await LinkedVault.make();
    electronMock.userData = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-links-user-'));
    fs.writeFileSync(path.join(electronMock.userData, 'vault-config.json'), JSON.stringify({ version: 2, vaults: [{ id: 'v', name: 'Main', path: vault.main }], activeVaultId: 'v' }));
    const guard = new LinkGuardedVault(new VaultManager());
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
    tools = new VaultTools(deps);
    options = { write: 'auto', denyList: true, protectAppFolders: true, access: vaultAccessOf([vault.workspace()], false)! };
  });

  afterEach(async () => {
    await vault.remove();
    fs.rmSync(electronMock.userData, { recursive: true, force: true });
  });

  const call = async (name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> => {
    const result = await tools.call(name, args, options);
    return { text: result.content.map((c) => c.text).join('\n'), isError: result.isError === true };
  };

  it('reads, finds and changes nothing closed', async () => {
    for (const at of vault.closed()) {
      const tries: [string, Record<string, unknown>][] = [
        ['vault_read', { path: at }],
        ['vault_comments', { path: at }],
        ['vault_comment_add', { path: at, quote: SECRET, text: 'x' }],
        ['vault_write', { path: at, mode: 'overwrite', content: 'x' }],
        ['vault_move', { from: at, to: 'open/taken.md' }],
      ];
      for (const [tool, args] of tries) {
        const got = await call(tool, args);
        expect([got.isError, got.text.includes(SECRET)], `${tool} ${at}`).toEqual([true, false]);
      }
      expect((await call('vault_search', { query: SECRET, path: at })).text.replaceAll(`"${SECRET}"`, ''), at).not.toContain(SECRET);
    }
    expect(await vault.untouched()).toBe(true);
    expect((await call('vault_read', { path: 'fine/a.md' })).text).toContain('plain words');
  });

  it('does not tell a file that is there from one that is not, and lists no link out of the vault', async () => {
    const [there, gone] = [await call('vault_read', { path: 'alias/x.md' }), await call('vault_read', { path: 'alias/none.md' })];
    expect(gone.text.replace('none.md', '#')).toBe(there.text.replace('x.md', '#'));
    const listed = (await call('vault_list', {})).text;
    expect(listed).not.toMatch(/(alias|deep|to-never|to-chats|to-keys|out)/);
    expect(listed).toContain('open/a.md');
  });
});
