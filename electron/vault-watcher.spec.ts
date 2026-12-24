import * as nodePath from 'node:path';
import { OwnWriteLedger } from './own-write-ledger';
import {
  ExternalVaultChanges,
  VaultChangeAnnouncer,
} from './vault-change-announcer';
import { VaultWatcher } from './vault-watcher';
import { FakeWatcher } from './vault-watcher.fixture';

/**
 * `electron/vault-watcher.ts` takes the real chokidar watcher in through a
 * factory (ADR-0045), so the tests drive a fake `MinimalFsWatcher` and
 * assert what lands on the announcer. Fake timers advance the debounce.
 */

const VAULT_ID = 'vtest';

describe('VaultWatcher', () => {
  let root: string;
  let watcher: FakeWatcher | null;
  let factoryRoots: string[];
  let inside: string[];
  let leftOut: (readonly string[])[];
  let enabled: boolean;
  let ledger: OwnWriteLedger;
  let announced: ExternalVaultChanges[];
  let fullRefreshes: number;
  let warnings: string[];
  let subject: VaultWatcher;

  beforeEach(() => {
    vi.useFakeTimers();
    root = nodePath.resolve('/vault');
    watcher = null;
    factoryRoots = [];
    inside = [];
    leftOut = [];
    enabled = true;
    ledger = new OwnWriteLedger();
    announced = [];
    fullRefreshes = 0;
    warnings = [];
    subject = new VaultWatcher({
      vaults: () => [{ id: VAULT_ID, path: root }],
      isEnabled: () => enabled,
      ledger,
      announcer: {
        announceFullRefresh: () => {
          fullRefreshes++;
        },
        announceExternal: (changes) => {
          announced.push(changes);
        },
      } as VaultChangeAnnouncer,
      vaultsInside: () => inside,
      watchFactory: (watchRoot, others) => {
        factoryRoots.push(watchRoot);
        leftOut.push(others);
        watcher = new FakeWatcher();
        return watcher;
      },
      log: (message, level) => {
        if (level === 'warn') {
          warnings.push(message);
        }
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Starts the watcher, fires chokidar's `ready`, returns the fake. */
  async function started(): Promise<FakeWatcher> {
    await subject.syncFromConfig();
    if (!watcher) {
      throw new Error('watchFactory was not called');
    }
    watcher.ready();
    return watcher;
  }

  function pathOf(...segments: string[]): string {
    return nodePath.join(root, ...segments);
  }

  it('does nothing while disabled', async () => {
    enabled = false;
    await subject.syncFromConfig();
    expect(subject.isRunning()).toBe(false);
    expect(factoryRoots).toEqual([]);
  });

  it('follows enabled -> disabled -> enabled through syncFromConfig', async () => {
    await subject.syncFromConfig();
    expect(subject.isRunning()).toBe(true);
    expect(factoryRoots).toEqual([root]);

    enabled = false;
    await subject.syncFromConfig();
    expect(subject.isRunning()).toBe(false);
    expect(watcher?.closed.value).toBe(true);

    enabled = true;
    await subject.syncFromConfig();
    expect(subject.isRunning()).toBe(true);
    expect(factoryRoots).toEqual([root, root]);
  });

  it('starts over when a vault inside the watched one comes or goes, and only then', async () => {
    await started();
    inside = [pathOf('code', 'app')];
    await subject.syncFromConfig();
    await subject.syncFromConfig();
    inside = [];
    await subject.syncFromConfig();
    expect(leftOut).toEqual([[], [pathOf('code', 'app')], []]);
  });

  it('two switches while the old watcher still closes leave one watcher, on the last folder', async () => {
    const first = await started();
    let closed: () => void = () => undefined;
    first.close = () => new Promise<void>((resolve) => (closed = resolve));

    root = nodePath.resolve('/second');
    const toSecond = subject.syncFromConfig();
    root = nodePath.resolve('/third');
    const toThird = subject.syncFromConfig();
    await Promise.resolve();
    closed();
    await Promise.all([toSecond, toThird]);

    expect(factoryRoots).toEqual([nodePath.resolve('/vault'), nodePath.resolve('/third')]);
    expect(watcher?.closed.value).toBe(false);
  });

  it('is a no-op when the effective root is unchanged', async () => {
    await subject.syncFromConfig();
    await subject.syncFromConfig();
    await subject.syncFromConfig();
    expect(factoryRoots).toEqual([root]);
  });

  it('drops events that arrive before chokidar is ready', async () => {
    await subject.syncFromConfig();
    watcher!.file('change', pathOf('a.md'), 1);
    vi.advanceTimersByTime(300);
    expect(announced).toEqual([]);
  });

  it('coalesces a burst into one round', async () => {
    const w = await started();
    w.file('add', pathOf('a.md'), 1);
    w.file('change', pathOf('b.md'), 2);
    w.file('change', pathOf('b.md'), 3);
    vi.advanceTimersByTime(299);
    expect(announced).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(announced).toEqual([{ vaultId: VAULT_ID, changedPaths: ['a.md', 'b.md'], deletedPaths: [] }]);
  });

  it('drops the app\'s own echoes via the ledger', async () => {
    const w = await started();
    ledger.recordWrite(VAULT_ID, 'a.md', 42);
    w.file('change', pathOf('a.md'), 42);
    ledger.recordStructural(VAULT_ID, 'gone.md');
    w.file('unlink', pathOf('gone.md'));
    vi.advanceTimersByTime(300);
    expect(announced).toEqual([]);
  });

  it('reports an external delete as a per-file delete event', async () => {
    const w = await started();
    w.file('unlink', pathOf('notes/a.md'));
    vi.advanceTimersByTime(300);
    expect(announced).toEqual([{ vaultId: VAULT_ID, changedPaths: [], deletedPaths: ['notes/a.md'] }]);
  });

  it('expands a deleted folder into its child file events, never the folder path', async () => {
    const w = await started();
    w.file('unlink', pathOf('notes/a.md'));
    w.file('unlink', pathOf('notes/b.md'));
    w.emit('unlinkDir', pathOf('notes'));
    vi.advanceTimersByTime(300);
    expect(announced).toEqual([
      { vaultId: VAULT_ID, changedPaths: [], deletedPaths: ['notes/a.md', 'notes/b.md'] },
    ]);
  });

  it('names a comment file beside its note, so both reload', async () => {
    const w = await started();
    w.file('change', pathOf('notes/a.md'), 1);
    w.file('change', pathOf('notes/a.md.review.yaml'), 1);
    w.file('unlink', pathOf('notes/b.md.review.yaml'));
    vi.advanceTimersByTime(300);
    expect(announced).toEqual([
      { vaultId: VAULT_ID, changedPaths: ['notes/a.md'], deletedPaths: [], otherPaths: ['notes/a.md.review.yaml', 'notes/b.md.review.yaml'] },
    ]);
  });

  it('pushes a round that names the other files, and none for a folder alone', async () => {
    const w = await started();
    w.file('change', pathOf('attachments/pic.png'), 1);
    w.emit('addDir', pathOf('new-folder'));
    vi.advanceTimersByTime(300);
    expect(announced).toEqual([{ vaultId: VAULT_ID, changedPaths: [], deletedPaths: [], otherPaths: ['attachments/pic.png'] }]);
    w.emit('addDir', pathOf('another-folder'));
    vi.advanceTimersByTime(300);
    expect(announced[1]).toEqual({ vaultId: VAULT_ID, changedPaths: [], deletedPaths: [] });
  });

  it('last event wins when a path flips between changed and deleted', async () => {
    const w = await started();
    w.file('unlink', pathOf('a.md'));
    w.file('add', pathOf('a.md'), 1);
    vi.advanceTimersByTime(300);
    expect(announced).toEqual([{ vaultId: VAULT_ID, changedPaths: ['a.md'], deletedPaths: [] }]);
  });

  it('ignores paths outside the vault root', async () => {
    const w = await started();
    w.file('change', pathOf('..', 'elsewhere.md'), 1);
    vi.advanceTimersByTime(300);
    expect(announced).toEqual([]);
  });

  it('stops on a watcher error and logs a warning', async () => {
    const w = await started();
    w.emit('error', new Error('root vanished'));
    expect(subject.isRunning()).toBe(false);
    expect(warnings).toHaveLength(1);
  });

  it.each([
    ['the watcher fails', (w: FakeWatcher) => w.emit('error', new Error('root vanished'))],
    ['the folder itself is told gone', (w: FakeWatcher) => w.emit('unlinkDir', root)],
  ])('has everything looked at again once the vault\'s folder is gone: %s', async (_name, goes) => {
    const w = await started();
    fullRefreshes = 0;
    goes(w);
    expect([subject.isRunning(), fullRefreshes]).toEqual([false, 1]);
  });

  describe('releaseWhile (D-172)', () => {
    it('only runs the operation when the watcher is off or watches another vault', async () => {
      await expect(subject.releaseWhile(VAULT_ID, () => Promise.resolve('off'))).resolves.toBe('off');
      expect(factoryRoots).toEqual([]);
      const w = await started();
      await expect(subject.releaseWhile('other', () => Promise.resolve('other'))).resolves.toBe('other');
      expect(w.closed.value).toBe(false);
      expect(factoryRoots).toEqual([root]);
    });

    it('closes the watcher for the operation, re-attaches it and refreshes once it is ready', async () => {
      const first = await started();
      fullRefreshes = 0;
      let closedDuring = false;
      await subject.releaseWhile(VAULT_ID, () => {
        closedDuring = first.closed.value && !subject.isRunning();
        return Promise.resolve();
      });
      expect(closedDuring).toBe(true);
      expect(factoryRoots).toEqual([root, root]);
      expect(fullRefreshes).toBe(0);
      watcher?.ready();
      expect(fullRefreshes).toBe(1);
      await expect(subject.idle()).resolves.toBeUndefined();
    });

    it('re-attaches after a failed operation and rethrows its error', async () => {
      await started();
      await expect(subject.releaseWhile(VAULT_ID, () => Promise.reject(new Error('EPERM')))).rejects.toThrow('EPERM');
      expect(subject.isRunning()).toBe(true);
      expect(factoryRoots).toEqual([root, root]);
    });

    it('delivers the pending batch before closing instead of dropping it', async () => {
      const w = await started();
      w.file('change', pathOf('notes', 'a.md'), 1);
      await subject.releaseWhile(VAULT_ID, () => Promise.resolve());
      expect(announced).toEqual([{ vaultId: VAULT_ID, changedPaths: ['notes/a.md'], deletedPaths: [] }]);
    });

    it('defers a settings sync during the operation and re-arms from the current config', async () => {
      await started();
      fullRefreshes = 0;
      await subject.releaseWhile(VAULT_ID, async () => {
        enabled = false;
        await subject.syncFromConfig();
        expect(factoryRoots).toEqual([root]);
      });
      expect(subject.isRunning()).toBe(false);
      expect(fullRefreshes).toBe(0);
      await expect(subject.idle()).resolves.toBeUndefined();
    });

    it('nested releases re-attach once, after the outer one', async () => {
      await started();
      await subject.releaseWhile(VAULT_ID, () => subject.releaseWhile(VAULT_ID, () => Promise.resolve()));
      expect(factoryRoots).toEqual([root, root]);
    });
  });
});
