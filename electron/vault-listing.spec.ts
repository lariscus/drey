import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Folders `readdir` fails for, by absolute path, with the code of the failure. */
const denied = vi.hoisted(() => new Map<string, string>());
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  const readdir = (dir: string, options: { withFileTypes: true }): Promise<unknown> => {
    const code = denied.get(dir);
    return code === undefined ? real.readdir(dir, options) : Promise.reject(Object.assign(new Error(`${code}: ${dir}`), { code }));
  };
  return { ...real, readdir };
});
const userData = vi.hoisted(() => ({ path: '' }));
vi.mock('electron', () => ({ app: { getPath: () => userData.path }, dialog: {}, shell: {}, BrowserWindow: { getAllWindows: () => [] } }));

import type { VaultFileEntry } from '../shared/ipc-api';
import { VaultManager } from './vault-manager';

let tmp = '';
let root = '';
let manager: VaultManager;

function put(rel: string, content = 'x'): void {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const flat = (entries: readonly VaultFileEntry[]): string[] =>
  entries.flatMap((entry) => [
    `${entry.relativePath}${entry.ignored === true ? ' ignored' : ''}${entry.unreadable === true ? ' unreadable' : ''}`,
    ...flat(entry.children ?? []),
  ]);

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-listing-'));
  root = path.join(tmp, 'vault');
  userData.path = path.join(tmp, 'user-data');
  fs.mkdirSync(root);
  fs.mkdirSync(userData.path);
  fs.writeFileSync(path.join(userData.path, 'vault-config.json'), JSON.stringify({ version: 2, vaults: [{ id: 'v', name: 'V', path: root }], activeVaultId: 'v' }));
  manager = new VaultManager();
});
afterEach(() => {
  denied.clear();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('a vault that is a git repository', () => {
  beforeEach(() => {
    put('.git/HEAD');
    put('.gitignore', 'node_modules/\n');
    put('docs/a.md');
    put('node_modules/pkg/readme.md');
  });

  it('gives the indexes and searches only what git does not ignore', async () => {
    const { notes, ignoresSome, isIgnored } = await manager.searchableStats('v');
    expect(notes.map((note) => note.path)).toEqual(['docs/a.md']);
    expect(ignoresSome).toBe(true);
    expect(isIgnored('node_modules/pkg/new.md')).toBe(true);
    expect((await manager.searchableNotes('v')).paths).toEqual(['docs/a.md']);
  });

  it('keeps everything in the tree and marks the ignored folder', async () => {
    expect(flat(await manager.listFiles('v'))).toEqual(['docs', 'docs/a.md', 'node_modules ignored', 'node_modules/pkg', 'node_modules/pkg/readme.md']);
    expect(await manager.listMarkdownFiles('v')).toEqual(['docs/a.md', 'node_modules/pkg/readme.md']);
  });
});

describe('a folder that cannot be read', () => {
  beforeEach(() => {
    put('a.md');
    put('shut/b.md');
    put('z/c.md');
  });

  it('leaves the rest of the vault listed and is named', async () => {
    denied.set(path.join(root, 'shut'), 'EPERM');
    expect(await manager.listMarkdownFiles('v')).toEqual(['a.md', 'z/c.md']);
    expect(flat(await manager.listFiles('v'))).toEqual(['shut unreadable', 'z', 'z/c.md', 'a.md']);
    expect(await manager.searchableStats('v')).toMatchObject({ unread: ['shut'] });
  });

  it('is an error when it is the vault itself', async () => {
    denied.set(root, 'EPERM');
    await expect(manager.listMarkdownFiles('v')).rejects.toThrow('EPERM');
    await expect(manager.listFiles('v')).rejects.toThrow('EPERM');
    await expect(manager.searchableStats('v')).rejects.toThrow('EPERM');
  });

  it('is no gap when it was deleted meanwhile', async () => {
    denied.set(path.join(root, 'shut'), 'ENOENT');
    expect(await manager.searchableStats('v')).toMatchObject({ unread: [], notes: [{ path: 'a.md' }, { path: 'z/c.md' }] });
  });
});
