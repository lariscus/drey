import * as nodePath from 'node:path';
import type { WatchedVault } from './folder-watch';
import { OwnWriteLedger } from './own-write-ledger';
import type { ExternalVaultChanges } from './vault-change-announcer';
import { VaultWatcher } from './vault-watcher';
import { FakeWatcher } from './vault-watcher.fixture';

/** The watcher over a workspace of several folders: one watch each, told apart by the vault's id. */
const at = (...parts: string[]): string => nodePath.resolve('/work', ...parts);
const MAIN: WatchedVault = { id: 'main', path: at('main') };
const APP: WatchedVault = { id: 'app', path: at('main', 'code', 'app') };
const DOCS: WatchedVault = { id: 'docs', path: at('docs') };

describe('VaultWatcher over the folders of a workspace', () => {
  let shown: WatchedVault[];
  let enabled: boolean;
  let made: { readonly root: string; readonly others: readonly string[]; readonly watcher: FakeWatcher }[];
  let told: ExternalVaultChanges[];
  let refreshed: (string | undefined)[];
  let subject: VaultWatcher;

  const open = (vault: WatchedVault): FakeWatcher => {
    const found = made.filter(({ root, watcher }) => root === vault.path && !watcher.closed.value);
    expect(found).toHaveLength(1);
    return found[0]!.watcher;
  };
  const watched = (): string[] => made.filter(({ watcher }) => !watcher.closed.value).map(({ root }) => root).sort();
  const started = async (...vaults: WatchedVault[]): Promise<void> => {
    shown = vaults;
    await subject.syncFromConfig();
    made.forEach(({ watcher }) => watcher.ready());
  };

  beforeEach(() => {
    vi.useFakeTimers();
    shown = [];
    enabled = true;
    made = [];
    told = [];
    refreshed = [];
    subject = new VaultWatcher({
      vaults: () => shown,
      isEnabled: () => enabled,
      ledger: new OwnWriteLedger(),
      announcer: { announceFullRefresh: (id) => void refreshed.push(id), announceExternal: (changes) => void told.push(changes) },
      vaultsInside: (root) => shown.map((vault) => vault.path).filter((path) => path.startsWith(root + nodePath.sep)),
      watchFactory: (root, others) => {
        const watcher = new FakeWatcher();
        made.push({ root, others, watcher });
        return watcher;
      },
      log: () => undefined,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('tells each change under the id of the folder it was made in', async () => {
    await started(MAIN, DOCS);
    open(DOCS).file('change', at('docs', 'a.md'), 1);
    open(MAIN).file('unlink', at('main', 'a.md'));
    vi.advanceTimersByTime(300);
    expect(told).toHaveLength(2);
    expect(told).toContainEqual({ vaultId: 'docs', changedPaths: ['a.md'], deletedPaths: [] });
    expect(told).toContainEqual({ vaultId: 'main', changedPaths: [], deletedPaths: ['a.md'] });
  });

  it('watches a folder inside another one once, as its own', async () => {
    await started(MAIN, APP);
    expect(made.map(({ root, others }) => [root, others])).toEqual([[MAIN.path, [APP.path]], [APP.path, []]]);
  });

  it('follows folders that join and leave, and lets the others run', async () => {
    await started(MAIN);
    const main = open(MAIN);
    await started(MAIN, DOCS);
    expect(watched()).toEqual([DOCS.path, MAIN.path]);
    await started(MAIN);
    expect(watched()).toEqual([MAIN.path]);
    expect(open(MAIN)).toBe(main);
  });

  it('follows the switch to another workspace, a folder of both running on', async () => {
    await started(MAIN, DOCS);
    const docs = open(DOCS);
    await started({ id: 'other', path: at('other') }, DOCS);
    expect(watched()).toEqual([DOCS.path, at('other')]);
    expect(open(DOCS)).toBe(docs);
  });

  it('follows a folder to its new place', async () => {
    await started(MAIN, DOCS);
    const moved = { ...DOCS, path: at('papers') };
    await started(MAIN, moved);
    open(moved).file('change', at('papers', 'a.md'), 1);
    vi.advanceTimersByTime(300);
    expect(told).toEqual([{ vaultId: 'docs', changedPaths: ['a.md'], deletedPaths: [] }]);
  });

  it('refreshes a folder once it is watched, and when more changed than the system could tell', async () => {
    await started(MAIN, DOCS);
    expect(refreshed).toEqual(['main', 'docs']);
    open(DOCS).emit('missed');
    expect(refreshed).toEqual(['main', 'docs', 'docs']);
  });

  it('a folder whose watch fails stops alone, and is read anew once it is watched again', async () => {
    await started(MAIN, DOCS);
    refreshed = [];
    open(DOCS).emit('error', new Error('the share is gone'));
    expect(watched()).toEqual([MAIN.path]);
    refreshed = [];

    await started(MAIN); // its drive is away: it is not among the folders that are there
    expect(refreshed).toEqual([]);
    await started(MAIN, DOCS);
    expect(refreshed).toEqual(['docs']);
    expect(watched()).toEqual([DOCS.path, MAIN.path]);
  });

  it('switching it off closes all', async () => {
    await started(MAIN, DOCS);
    enabled = false;
    await subject.syncFromConfig();
    expect(watched()).toEqual([]);
    expect(subject.isRunning()).toBe(false);
  });

  it('a folder that moves with a watched one inside takes the holds of both, and only those', async () => {
    await started(MAIN, APP, DOCS);
    refreshed = [];
    let during: string[] = [];
    await subject.releaseWhile('main', () => Promise.resolve(void (during = watched())), at('main', 'code'));
    expect(during).toEqual([DOCS.path]);
    made.forEach(({ watcher }) => watcher.ready());
    expect(refreshed).toEqual(['main', 'app']);

    await subject.releaseWhile('main', () => Promise.resolve(void (during = watched())), at('main', 'notes'));
    expect(during).toEqual([DOCS.path, APP.path]);
  });

  it('a workspace that opens while a folder moves is watched at once, the held folder after the move', async () => {
    await started(MAIN);
    await subject.releaseWhile('main', async () => {
      await started(MAIN, DOCS);
      expect(watched()).toEqual([DOCS.path]);
    });
    expect(watched()).toEqual([DOCS.path, MAIN.path]);
  });
});
