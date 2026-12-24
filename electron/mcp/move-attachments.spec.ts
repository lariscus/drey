import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VaultTools, type VaultCallOptions, type VaultToolDeps, vaultAccessOf, type AccessWorkspace } from '../../shared/vault-tools';
import { createTempVaults, type TempVaults } from '../testing/temp-vaults';

const env = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => env.userData },
  dialog: {},
  shell: {},
  BrowserWindow: { getAllWindows: () => [] },
}));

import { LinkRewriter } from '../../shared/link-rewrite/rewriter';
import { VaultManager } from '../vault-manager';
import { LinkGuardedVault } from './link-guarded-vault';

/**
 * A tool's move takes a note's attachments along. Each one passes the same
 * checks as the note: one the caller may not read, or may not put where it
 * would go, or that would need a question, stays where it is.
 */
const WORKSPACE: AccessWorkspace = {
  active: true,
  pia: { default: 'open', folders: { 'main/open/closed': 'none', 'main/free/closed': 'none', 'main/open/diary': 'local' } },
  sources: [{ name: 'A', kind: 'main', vaultId: 'va' }],
};
// Every caller of the tools carries the deny list, which also names the binary files no tool reads.
const PROGRAM: VaultCallOptions = { write: 'auto', denyList: true, access: vaultAccessOf([WORKSPACE], false), scope: [] };
const LOCAL: VaultCallOptions = { write: 'auto', denyList: true, access: vaultAccessOf([WORKSPACE], true), scope: [] };

let vaults: TempVaults;
let manager: VaultManager;

beforeEach(() => {
  vaults = createTempVaults();
  env.userData = vaults.userData;
  manager = new VaultManager();
});

afterEach(() => {
  vaults.dispose();
});

async function call(options: VaultCallOptions, from: string, to: string): Promise<{ text: string; asked: number }> {
  const guard = new LinkGuardedVault(manager);
  let asked = 0;
  const deps: VaultToolDeps = {
    vault: guard,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } }),
    confirmWrite: async () => true,
    approve: async () => (asked++, true),
    rename: (request, mayTravel) => guard.rename(request, mayTravel),
    announce: () => undefined,
    announceRefresh: () => undefined,
  };
  const result = await new VaultTools(deps).call('vault_move', { from, to }, options);
  return { text: result.content.map((c) => c.text).join('\n'), asked };
}

function move(options: VaultCallOptions, attachment: string): Promise<{ text: string; asked: number }> {
  vaults.put(vaults.a, 'open/a.md', `[x](${attachment})`);
  vaults.put(vaults.a, `open/${attachment}`, 'content');
  return call(options, 'open/a.md', 'free/a.md');
}

describe('the attachments of a note a tool moves', () => {
  it('an open one goes along', async () => {
    expect((await move(PROGRAM, 'files/plan.csv')).text).toBe('Moved open/a.md → free/a.md. 1 attachment moved with it.');
    expect(vaults.exists(vaults.a, 'free/files/plan.csv')).toBe(true);
    expect(vaults.read(vaults.a, 'free/a.md')).toBe('[x](files/plan.csv)');
  });

  it.each(['files/photo.png', 'files/paper.pdf', 'files/sheet.xlsx'])('a file no tool reads as text goes along: %s', async (file) => {
    expect((await move(PROGRAM, file)).text).toContain('1 attachment moved with it');
    expect(vaults.exists(vaults.a, `free/${file}`)).toBe(true);
  });

  it.each([
    ['closed/plan.csv', false],
    ['closed/photo.png', false],
    ['diary/plan.csv', false],
    ['files/id_rsa', false],
    ['files/photo.png', true],
  ])("the owner's click on Pia's card takes along only what she could have moved: %s", async (file, goes) => {
    const card: VaultCallOptions = { scope: ['va'], write: 'auto', protectAppFolders: true, attachments: { access: vaultAccessOf([WORKSPACE], true), denyList: true } };
    await move(card, file);
    expect(vaults.exists(vaults.a, 'free/a.md')).toBe(true);
    expect(vaults.exists(vaults.a, `free/${file}`)).toBe(goes);
  });

  it("the owner's click takes nothing along that is on the workspace's Never read list", async () => {
    const listed = { ...WORKSPACE, deny: ['open/files/'] };
    await move({ scope: ['va'], write: 'auto', protectAppFolders: true, attachments: { access: vaultAccessOf([listed], true), denyList: true } }, 'files/plan.csv');
    expect(vaults.exists(vaults.a, 'open/files/plan.csv')).toBe(true);
    expect(vaults.read(vaults.a, 'free/a.md')).toBe('[x](../open/files/plan.csv)');
  });

  it.each([
    ['in a closed folder', PROGRAM, 'closed/plan.csv'],
    ['in a Private folder, for a reader without the right', PROGRAM, 'diary/plan.csv'],
    ['in a Private folder, for a reader with it: the move out would be asked', LOCAL, 'diary/plan.csv'],
    ['on the Never read list', { ...PROGRAM, access: vaultAccessOf([{ ...WORKSPACE, deny: ['open/files/**'] }], false) }, 'files/mine.csv'],
    ['on the deny list', PROGRAM, 'files/id_rsa'],
    ['that only the owner changes', { ...PROGRAM, readOnlyPaths: ['open/files/plan.csv'] }, 'files/plan.csv'],
    ['of a conversation that read Private', { ...LOCAL, bound: (): boolean => true }, 'files/plan.csv'],
  ] as const)('one %s stays, the link follows it, and nothing is said', async (_, options, attachment) => {
    const { text } = await move(options as VaultCallOptions, attachment);
    expect(vaults.exists(vaults.a, `open/${attachment}`)).toBe(true);
    expect(vaults.exists(vaults.a, `free/${attachment}`)).toBe(false);
    expect(vaults.read(vaults.a, 'free/a.md')).toBe(`[x](../open/${attachment})`);
    expect(text).toBe('Moved open/a.md → free/a.md. Links updated in 1 note.');
  });

  it('one that would land in a closed folder stays', async () => {
    const open: AccessWorkspace = { ...WORKSPACE, pia: { default: 'open', folders: { 'main/free/closed': 'none' } } };
    await move({ ...PROGRAM, access: vaultAccessOf([open], false) }, 'closed/plan.csv');
    expect(vaults.exists(vaults.a, 'open/closed/plan.csv')).toBe(true);
    expect(vaults.read(vaults.a, 'free/a.md')).toBe('[x](../open/closed/plan.csv)');
  });

  it('holds for a copy into another vault', async () => {
    vaults.put(vaults.a, 'n.md', '![](a/one.png) ![](a/two.png)');
    vaults.put(vaults.a, 'other.md', '![](a/one.png) ![](a/two.png)');
    vaults.put(vaults.a, 'a/one.png');
    vaults.put(vaults.a, 'a/two.png');
    const seen: unknown[] = [];
    const request = { fromRel: 'n.md', toRel: 'n.md', fromVaultId: 'va', toVaultId: 'vb', buffers: [] };
    const result = await new LinkRewriter(manager).apply(request, undefined, async (asset) => {
      seen.push(asset);
      return asset.from !== 'a/one.png';
    });
    expect(result.assets).toEqual([{ kind: 'copy', from: 'a/two.png', to: 'a/two.png' }]);
    expect(vaults.exists(vaults.b, 'a/one.png')).toBe(false);
    expect(seen).toContainEqual({ from: 'a/one.png', to: 'a/one.png', fromVaultId: 'va', toVaultId: 'vb' });
  });
});

describe('a folder a tool moves, with one inside that is closed', () => {
  const only = (over: Partial<AccessWorkspace>): AccessWorkspace => ({ ...WORKSPACE, pia: { default: 'open' }, ...over });
  const PRIVATE = only({ pia: { default: 'open', folders: { 'main/area/kept': 'local' } } });
  const seed = (): void => {
    vaults.put(vaults.a, 'area/kept/n.md', 'SECRET');
    vaults.put(vaults.a, 'area/b.md', '[n](kept/n.md)');
  };

  it.each([
    ['Deny', only({ pia: { default: 'open', folders: { 'main/area/kept': 'none' } } }), true],
    ['Private, for a reader without the right', PRIVATE, false],
    ['Never read', only({ deny: ['area/kept/'] }), true],
  ])('is not moved: %s', async (_, workspace, trusted) => {
    seed();
    const { text, asked } = await call({ ...PROGRAM, access: vaultAccessOf([workspace], trusted) }, 'area', 'other');
    expect(text).toMatch(/^Error: /);
    expect(asked).toBe(0);
    expect(vaults.exists(vaults.a, 'area/kept/n.md')).toBe(true);
    expect(vaults.exists(vaults.a, 'other')).toBe(false);
  });

  it('is asked for a reader that may read the Private one', async () => {
    seed();
    expect((await call({ ...LOCAL, access: vaultAccessOf([PRIVATE], true) }, 'area', 'other')).asked).toBe(1);
    expect(vaults.exists(vaults.a, 'other/kept/n.md')).toBe(true);
  });
});

describe('a note the caller may not read that links to what it moves', () => {
  it('gets its new link, and the caller is not told', async () => {
    vaults.put(vaults.a, 'plan.md', 'x');
    vaults.put(vaults.a, 'open/closed/n.md', '[p](../../plan.md)');
    expect((await call(PROGRAM, 'plan.md', 'new.md')).text).toBe('Moved plan.md → new.md.');
    expect(vaults.read(vaults.a, 'open/closed/n.md')).toBe('[p](../../new.md)');
  });

  it('is not named when it lies behind a link out of the vault', async () => {
    vaults.put(vaults.a, 'plan.md', 'x');
    vaults.put(vaults.b, 'x/n.md', '[[plan]]');
    vaults.put(vaults.a, 'open/closed/m.md', '');
    fs.symlinkSync(path.join(vaults.b, 'x'), path.join(vaults.a, 'open/closed/out'), 'junction');
    const { text } = await call(PROGRAM, 'plan.md', 'new.md');
    expect(text).not.toContain('closed');
  });
});
