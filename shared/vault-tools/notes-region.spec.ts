import { describe, expect, it } from 'vitest';
import type { PiaAccess } from '../../packages/workspace/src/pia-access';
import type { VaultStatus } from '../plugin-api/vault-types';
import { decideAccess, fromPrivate, vaultAccessOf, type AccessWorkspace } from './access';
import { ToolScope } from './scope';
import type { ToolVault } from './types';

type Source = AccessWorkspace['sources'][number];
const source = (vaultId: string, path: string, kind = 'folder', name = vaultId): Source => ({ vaultId, path, kind, name });
const workspace = (sources: readonly Source[], pia?: PiaAccess, more: Partial<AccessWorkspace> = {}): AccessWorkspace => ({ active: false, sources, ...(pia === undefined ? {} : { pia }), ...more });

/** The project of `open` is the open one: what a switch changes. */
const opened = (open: number, workspaces: readonly AccessWorkspace[]): AccessWorkspace[] => workspaces.map((one, i) => ({ ...one, active: i === open }));
const read = (workspaces: readonly AccessWorkspace[], vaultId: string, path: string, mayReadPrivate = false) => decideAccess(vaultAccessOf(workspaces, mayReadPrivate), vaultId, path);

const NOTES = source('notes', 'C:/notes', 'main');

describe('the marks of the notes folder across a switch', () => {
  const all = [
    workspace([source('a', 'C:/a', 'main'), source('notes', 'C:/notes', 'folder', 'n')], { default: 'ask', sources: { n: 'open' }, folders: { 'n/diary': 'open', 'n/work': 'none' } }),
    workspace([source('b', 'C:/b', 'main')]),
    workspace([NOTES], { default: 'ask', folders: { 'main/diary': 'local' } }, { notes: 'only' }),
  ];

  it.each([0, 1])('holds a mark whichever workspace wrote it, with project %i open', (open) => {
    const now = opened(open, all);
    expect(read(now, 'notes', 'diary/x.md')).toBe('local');
    expect(read(now, 'notes', 'diary/deep/x.md')).toBe('local');
    expect(read(now, 'notes', 'work/x.md')).toBe('none');
    expect(read(now, 'notes', 'free/x.md')).toBe('open');
  });

  it('opens a Private folder for a trusted connection only, and says where it came from', () => {
    const access = vaultAccessOf(opened(0, all), true);
    expect(decideAccess(access, 'notes', 'diary/x.md')).toBe('open');
    expect(fromPrivate(access, 'notes', 'diary/x.md')).toBe(true);
    expect(decideAccess(access, 'notes', 'work/x.md')).toBe('none');
  });

  it('holds the mark of a project the notes folder lies in, and of the notes folder read through it', () => {
    const nested = [
      workspace([source('a', 'C:/a', 'main')]),
      workspace([source('big', 'D:/big', 'main')], { default: 'ask', folders: { 'main/notes': 'local' } }),
      workspace([source('notes', 'D:/big/notes', 'main')], { default: 'ask', folders: { 'main/x': 'none' } }, { notes: 'only' }),
    ];
    expect(read(opened(0, nested), 'notes', 'y.md')).toBe('local');
    expect(read(opened(1, nested), 'big', 'notes/x/y.md')).toBe('none');
    expect(read(opened(1, nested), 'big', 'notes/y.md')).toBe('local');
    expect(read(opened(1, nested), 'big', 'other/y.md')).toBe('open');
  });

  it('closes a project that lies in the notes folder while another one is open', () => {
    const inside = [workspace([source('a', 'C:/a', 'main')]), workspace([source('p', 'C:/notes/p', 'main')]), workspace([NOTES], undefined, { notes: 'only' })];
    expect(read(opened(0, inside), 'notes', 'p/x.md')).toBe('none');
    expect(read(opened(0, inside), 'notes', 'x.md')).toBe('open');
    expect(read(opened(1, inside), 'notes', 'p/x.md')).toBe('open');
  });

  it('leaves every folder outside it to the open project, as before', () => {
    const shared = [
      workspace([source('a', 'C:/a', 'main'), source('s', 'C:/s')], { default: 'ask', sources: { s: 'open' } }),
      workspace([source('b', 'C:/b', 'main'), source('s', 'C:/s')], { default: 'ask', sources: { s: 'none' } }),
      workspace([NOTES], undefined, { notes: 'only' }),
    ];
    expect(read(opened(0, shared), 's', 'x.md')).toBe('open');
    expect(read(opened(1, shared), 's', 'x.md')).toBe('none');
  });
});

describe('the reach of a request that runs during a switch', () => {
  const status = (id: string): VaultStatus => ({ id, name: id, path: `C:/${id}`, exists: true, active: false });

  it('keeps the vaults it started with and gets none of the project opened meanwhile', () => {
    let listed = [status('a'), status('notes')];
    let active = 'a';
    const vault = { listVaults: () => listed, getActiveVaultId: () => active } as unknown as ToolVault;
    const access = vaultAccessOf(opened(0, [workspace([source('a', 'C:/a', 'main')]), workspace([source('b', 'C:/b', 'main')]), workspace([NOTES], undefined, { notes: 'only' })]), false);
    const reach = { vaults: vault.listVaults(), activeVaultId: vault.getActiveVaultId() };
    [listed, active] = [[status('b'), status('notes')], 'b'];
    const scope = new ToolScope(vault, { ...(access === undefined ? {} : { access }), reach });
    expect(scope.inScope.map(({ id }) => id)).toEqual(['a', 'notes']);
    expect(scope.one(undefined)).toMatchObject({ id: 'a' });
    expect(scope.one('b')).toHaveProperty('error');
  });
});
