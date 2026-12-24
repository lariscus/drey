import { TestBed } from '@angular/core/testing';
import type { AppliedOps, MrsfComment, MrsfSidecar, SidecarOp } from '../../../shared/review';
import { COMMENTS_BACKUP_ID } from '../services/comments-backup-id';
import { LogService } from '../services/log.service';
import { OpenDocsStore } from '../services/open-docs.store';
import { UnsavedTabsService } from '../services/unsaved-tabs.service';
import { ToastService } from '../states';
import { CommentOutbox } from './comment-outbox.service';
import { ReviewBridge } from './review-bridge.fixture';

const comment = (id: string): MrsfComment => ({ id, author: 'Paul', timestamp: '2026-12-22T10:00:00Z', text: `By ${id}`, resolved: false, line: 1 });
const adds = (...ids: string[]): SidecarOp[] => ids.map((id) => ({ kind: 'add', comment: comment(id) }));

/** What was changed on comments and is not in their files yet, whatever becomes of the note's tab. */
describe('the outbox of comments', () => {
  let bridge: ReviewBridge;
  let backups: Map<string, string>;
  let open: Set<string>;
  let toast: ReturnType<typeof vi.fn>;
  let outbox: CommentOutbox;
  let tabs: UnsavedTabsService;

  const inFile = (path: string): string[] => {
    let ids: string[] = [];
    bridge.elsewhere(path, (sidecar: MrsfSidecar) => (ids = sidecar.comments().map((c) => c.id)));
    return ids;
  };

  /** A window over the same files and the same kept copies. */
  async function start(): Promise<void> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: LogService, useValue: { record: vi.fn() } },
        { provide: ToastService, useValue: { show: toast } },
        { provide: OpenDocsStore, useValue: { has: (key: string) => open.has(key) } },
      ],
    });
    outbox = TestBed.inject(CommentOutbox);
    tabs = TestBed.inject(UnsavedTabsService);
    await outbox.ready;
  }

  const failing = async (key: string, ...ids: string[]): Promise<void> => {
    bridge.failure = new Error('EPERM');
    outbox.add(key, adds(...ids));
    expect(await outbox.flush(key)).toBe(false);
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    bridge = new ReviewBridge('Robert');
    backups = new Map();
    open = new Set();
    toast = vi.fn();
    (window as unknown as { dreyApi: unknown }).dreyApi = {
      ...bridge.api,
      readSessionBackup: async (id: string) => (backups.has(id) ? { content: backups.get(id)!, savedMs: 1 } : null),
      writeSessionBackup: async (id: string, content: string) => void backups.set(id, content),
      deleteSessionBackups: async (ids: string[]) => ids.forEach((id) => backups.delete(id)),
    };
    await start();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
    delete (window as unknown as { dreyApi?: unknown }).dreyApi;
  });

  it('a failure is told for its note alone, and a success on another note leaves it', async () => {
    await failing('v1::a.md', 'c1');
    bridge.failure = null;
    outbox.add('v1::b.md', adds('c2'));
    expect(await outbox.flush('v1::b.md')).toBe(true);
    expect([...outbox.failed()]).toEqual(['v1::a.md']);
  });

  it('tries again by itself with a growing delay, and at once when the window gets the focus', async () => {
    const write = vi.spyOn(window.dreyApi, 'changeReviewSidecar');
    await failing('v1::a.md', 'c1');
    await vi.advanceTimersByTimeAsync(2000);
    expect(write).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2000);
    expect(write).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2000);
    expect(write).toHaveBeenCalledTimes(3);
    bridge.failure = null;
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect(inFile('a.md')).toEqual(['c1']);
    expect(outbox.failed().size).toBe(0);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(write).toHaveBeenCalledTimes(4);
  });

  it('what is added while a write is under way stands behind it and is not written twice', async () => {
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    const change = window.dreyApi.changeReviewSidecar;
    const sent: number[] = [];
    window.dreyApi.changeReviewSidecar = async (vaultId, path, ops): Promise<AppliedOps> => {
      sent.push(ops.length);
      await held;
      return change(vaultId, path, ops);
    };
    outbox.add('v1::a.md', adds('c1'));
    const first = outbox.flush('v1::a.md');
    await vi.advanceTimersByTimeAsync(0);
    outbox.add('v1::a.md', adds('c2'));
    release();
    expect(await first).toBe(false);
    expect(await outbox.flush('v1::a.md')).toBe(true);
    expect(sent).toEqual([1, 1]);
    expect(inFile('a.md')).toEqual(['c1', 'c2']);
  });

  it('goes along with a moved note, a moved folder and a move into another vault', async () => {
    await failing('v1::old/a.md', 'c1');
    await failing('v1::old/deep/b.md', 'c2');
    await failing('v1::older.md', 'c3');
    tabs.retarget('v1::old', 'v2::new');
    bridge.failure = null;
    expect([...outbox.failed()].sort()).toEqual(['v1::older.md', 'v2::new/a.md', 'v2::new/deep/b.md']);
    await tabs.flush();
    expect([inFile('new/a.md'), inFile('new/deep/b.md'), inFile('older.md'), inFile('old/a.md')]).toEqual([['c1'], ['c2'], ['c3'], []]);
  });

  it('a note moved while its write is under way: the failure is told and tried again under the new name', async () => {
    let fail = (_error: Error): void => undefined;
    const change = window.dreyApi.changeReviewSidecar;
    window.dreyApi.changeReviewSidecar = () => new Promise((_resolve, reject) => (fail = reject));
    outbox.add('v1::a.md', adds('c1'));
    const first = outbox.flush('v1::a.md');
    await vi.advanceTimersByTimeAsync(0);
    tabs.retarget('v1::a.md', 'v1::b.md');
    window.dreyApi.changeReviewSidecar = change;
    fail(new Error('CommentedFileGoneError: the note is not there'));
    await first;
    expect([...outbox.failed()]).toEqual(['v1::b.md']);
    await vi.advanceTimersByTimeAsync(2000);
    expect(inFile('b.md')).toEqual(['c1']);
  });

  it('is there again after a reload or a crash, is written, and its copy goes', async () => {
    await failing('v1::a.md', 'c1');
    await vi.advanceTimersByTimeAsync(0);
    expect(backups.has(COMMENTS_BACKUP_ID)).toBe(true);
    bridge.failure = null;
    await start();
    expect(outbox.pending('v1::a.md')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(inFile('a.md')).toEqual(['c1']);
    expect(backups.size).toBe(0);
  });

  it('a damaged copy stops nothing', async () => {
    backups.set(COMMENTS_BACKUP_ID, JSON.stringify([{ vaultId: 'v1', path: 'a.md', ops: [{ kind: 'nonsense' }] }, 7, { vaultId: 'v1', path: 'b.md', ops: adds('c2') }]));
    await start();
    expect([outbox.pending('v1::a.md').length, outbox.pending('v1::b.md').length]).toEqual([0, 1]);
  });

  it('before an exit it counts the open notes and keeps every one; without a copy they count as lost', async () => {
    open.add('v1::a.md');
    await failing('v1::a.md', 'c1');
    await failing('v1::closed.md', 'c2');
    expect(await tabs.flush()).toBe(1);
    expect(tabs.kept()).toBe(1);
    expect(backups.get(COMMENTS_BACKUP_ID)).toContain('closed.md');
    window.dreyApi.writeSessionBackup = () => Promise.reject(new Error('ENOSPC'));
    expect(await tabs.flush()).toBe(2);
    expect(tabs.kept()).toBe(0);
  });

  it('a deleted folder takes what waits for its notes along', async () => {
    await failing('v1::old/a.md', 'c1');
    await failing('v1::b.md', 'c2');
    tabs.forget('v1::old');
    expect([...outbox.failed()]).toEqual(['v1::b.md']);
  });

  it('a closed note that is gone for good is given up and said; an open one keeps waiting', async () => {
    open.add('v1::open.md');
    bridge.failure = new Error('CommentedFileGoneError: the note is not there');
    for (const key of ['v1::a.md', 'v1::open.md']) {
      outbox.add(key, adds('c1'));
      await outbox.flush(key);
    }
    expect(toast).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(toast).toHaveBeenCalledExactlyOnceWith({ text: expect.stringContaining('a.md'), kind: 'error' });
    expect([...outbox.failed()]).toEqual(['v1::open.md']);
  });
});
