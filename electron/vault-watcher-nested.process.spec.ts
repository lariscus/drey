import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** The real watcher over a workspace whose main folder holds one of its repositories, attached as `app-services.ts` does. */
const electronMock = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({ app: { getPath: () => electronMock.userData }, dialog: {}, shell: {}, BrowserWindow: { getAllWindows: () => [] } }));

import type { VaultFileEntry } from '../shared/ipc-api';
import { OwnWriteLedger } from './own-write-ledger';
import type { ExternalVaultChanges } from './vault-change-announcer';
import { watchVaultFolder } from './vault-fs-watcher';
import { VaultManager } from './vault-manager';
import { VaultWatcher } from './vault-watcher';
import { WorkspaceManager } from './workspace';

let tmp: string;
let vaults: VaultManager;
let workspaces: WorkspaceManager;
let watcher: VaultWatcher;
let heard: string[];
let tell: () => void;

const at = (...parts: string[]): string => path.join(tmp, ...parts);

function put(...parts: string[]): void {
  fs.mkdirSync(path.dirname(at(...parts)), { recursive: true });
  fs.writeFileSync(at(...parts), `# ${Date.now()}`);
}

/** Resolves once the watcher named the change; one waits at a time. */
async function named(rel: string): Promise<void> {
  while (!heard.includes(rel)) {
    await new Promise<void>((resolve) => (tell = resolve));
  }
}

const treeOf = (entries: readonly VaultFileEntry[]): string[] => entries.flatMap((entry) => [entry.relativePath, ...treeOf(entry.children ?? [])]);

beforeEach(async () => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'drey-watch-nested-')));
  electronMock.userData = at('userData');
  fs.mkdirSync(at('userData'));
  put('main', 'note.md');
  put('main', 'code', 'app', 'readme.md');
  put('main', 'code', 'late', 'readme.md');
  const ledger = new OwnWriteLedger();
  vaults = new VaultManager(ledger, undefined, { releaseWhile: (id, op, folder) => watcher.releaseWhile(id, op, folder) });
  workspaces = new WorkspaceManager(vaults, at('userData', 'workspace-config.json'));
  const made = await workspaces.create({ name: 'Main', color: '#93c47f', mainFolder: at('main'), folders: [at('main', 'code', 'app')], existingFolder: true, readOnlyFolders: [] });
  expect(made.ok).toBe(true);
  heard = [];
  tell = () => undefined;
  watcher = new VaultWatcher({
    vaults: () => vaults.listVaults().filter((vault) => vault.exists),
    isEnabled: () => true,
    ledger,
    announcer: {
      announceFullRefresh: () => undefined,
      announceExternal: ({ vaultId, changedPaths, deletedPaths }: ExternalVaultChanges) => {
        const name = path.basename(vaults.listVaults().find((vault) => vault.id === vaultId)?.path ?? vaultId);
        heard.push(...[...changedPaths, ...deletedPaths].map((rel) => `${name}:${rel}`));
        tell();
      },
    } as unknown as ConstructorParameters<typeof VaultWatcher>[0]['announcer'],
    vaultsInside: (root) => vaults.vaultsInside(root),
    watchFactory: watchVaultFolder,
    log: () => undefined,
    debounceMs: 50,
  });
  await watcher.syncFromConfig();
  await watcher.idle();
});

afterEach(async () => {
  await watcher.stop();
  fs.rmSync(tmp, { recursive: true, force: true });
});

it('tells a change in a repository inside the main folder once, as the repository\'s', async () => {
  put('main', 'code', 'app', 'readme.md');
  put('main', 'code', 'app', 'new.md');
  put('main', 'note.md');
  put('main', 'code', 'plain.md');
  for (const change of ['app:readme.md', 'app:new.md', 'main:note.md', 'main:code/plain.md']) {
    await named(change);
  }
  expect([...heard].sort()).toEqual(['app:new.md', 'app:readme.md', 'main:code/plain.md', 'main:note.md']);
  expect(treeOf(await vaults.listFiles()).filter((rel) => rel.startsWith('code/app'))).toEqual([]);
});

it('tells it as the repository\'s for one that joins the workspace while it watches', async () => {
  await workspaces.registerAsRepository(at('main', 'code', 'late'));
  await watcher.syncFromConfig();
  await watcher.idle();
  put('main', 'code', 'late', 'readme.md');
  put('main', 'note.md');
  await named('late:readme.md');
  await named('main:note.md');
  expect([...heard].sort()).toEqual(['late:readme.md', 'main:note.md']);
});

it('leaves out the folders git ignores', async () => {
  fs.mkdirSync(at('main', 'code', 'app', '.git'));
  fs.writeFileSync(at('main', 'code', 'app', '.gitignore'), 'node_modules/\nout/*\n');
  put('main', 'code', 'app', 'node_modules', 'left', 'readme.md');
  put('main', 'code', 'app', 'docs', 'a.md');
  await watcher.stop();
  await watcher.syncFromConfig();
  await watcher.idle();
  put('main', 'code', 'app', 'node_modules', 'left', 'readme.md');
  put('main', 'code', 'app', 'docs', 'a.md');
  await named('app:docs/a.md');
  expect(heard).toEqual(['app:docs/a.md']);
});

it('moves a folder with a watched repository in it, and hears of the repository at its new place', async () => {
  await vaults.renameEntry('code', 'src');
  await watcher.syncFromConfig();
  await watcher.idle();
  put('main', 'src', 'app', 'new.md');
  await named('app:new.md');
  expect(heard).toEqual(['app:new.md']);
});
