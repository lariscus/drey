import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { NoteHistoryLimits, NoteHistoryStore, THROTTLE_MS } from './note-history-store';

/**
 * `note-history-store.ts` (ADR-0060). Real temp folders:
 * the store is nothing but file bookkeeping.
 */
describe('NoteHistoryStore', () => {
  let root: string;
  let now: number;
  let limits: NoteHistoryLimits;
  let store: NoteHistoryStore;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-history-'));
    now = 1_000_000_000_000;
    limits = { enabled: true, keepDays: 30, maxPerFile: 50 };
    store = new NoteHistoryStore({ root, limits: () => limits, now: () => now, replace: (file, text) => fs.promises.writeFile(file, text, 'utf8') });
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  const texts = async (vault: string, rel: string): Promise<Array<string | null>> => {
    const entries = await store.list(vault, rel);
    return Promise.all(entries.map((e) => store.read(vault, rel, e.id)));
  };

  it('records versions newest first and reads them back', async () => {
    expect(await store.capture({ vaultId: 'v1', relPath: 'a.md', content: 'one', origin: 'save' })).toBe(true);
    now += 1000;
    expect(await store.capture({ vaultId: 'v1', relPath: 'a.md', content: 'two', origin: 'mcp' })).toBe(true);
    const entries = await store.list('v1', 'a.md');
    expect(entries.map((e) => e.origin)).toEqual(['mcp', 'save']);
    expect(await texts('v1', 'a.md')).toEqual(['two', 'one']);
    expect(await store.list('v1', 'other.md')).toEqual([]);
  });

  it('skips what it should not keep', async () => {
    expect(await store.capture({ vaultId: 'v1', relPath: 'pic.png', content: 'x', origin: 'app' })).toBe(false);
    expect(await store.capture({ vaultId: 'v1', relPath: 'chats/2026/c.md', content: 'x', origin: 'app' })).toBe(false);
    expect(await store.capture({ vaultId: 'v1', relPath: '.drafts/unnamed-1.md', content: 'x', origin: 'app' })).toBe(false);
    expect(await store.capture({ vaultId: 'v1', relPath: 'a.md', content: 'same', origin: 'app' })).toBe(true);
    expect(await store.capture({ vaultId: 'v1', relPath: 'a.md', content: 'same', origin: 'app' })).toBe(false);
    // A replace keeps the file's text; the open tab that follows it gives the same text without the CRs.
    expect(await store.capture({ vaultId: 'v1', relPath: 'b.md', content: 'x\r\ny\r\n', origin: 'tags' })).toBe(true);
    expect(await store.capture({ vaultId: 'v1', relPath: 'b.md', content: 'x\ny\n', origin: 'external' })).toBe(false);
    limits = { ...limits, enabled: false };
    expect(await store.capture({ vaultId: 'v1', relPath: 'a.md', content: 'different', origin: 'app' })).toBe(false);
  });

  it('says whether the history holds a text, one it held already included', async () => {
    const note = { vaultId: 'v1', relPath: 'a.md', content: 'mine', origin: 'discarded' };
    expect(await store.keep(note)).toBe(true);
    expect(await store.keep(note)).toBe(true);
    expect(await store.list('v1', 'a.md')).toHaveLength(1);
    expect(await store.keep({ ...note, relPath: 'a.ts' })).toBe(false);
    limits = { ...limits, enabled: false };
    expect(await store.keep({ ...note, content: 'newer' })).toBe(false);
  });

  it('throttles only throttled captures', async () => {
    await store.capture({ vaultId: 'v1', relPath: 'a.md', content: 'one', origin: 'save' }, { throttled: true });
    now += THROTTLE_MS - 1;
    expect(await store.capture({ vaultId: 'v1', relPath: 'a.md', content: 'two', origin: 'save' }, { throttled: true })).toBe(false);
    expect(await store.capture({ vaultId: 'v1', relPath: 'a.md', content: 'two', origin: 'assistant' })).toBe(true);
    now += THROTTLE_MS;
    expect(await store.capture({ vaultId: 'v1', relPath: 'a.md', content: 'three', origin: 'save' }, { throttled: true })).toBe(true);
    expect(await texts('v1', 'a.md')).toEqual(['three', 'two', 'one']);
  });

  it('drops the oldest past the count and everything past the age', async () => {
    limits = { enabled: true, keepDays: 30, maxPerFile: 2 };
    for (const text of ['one', 'two', 'three']) {
      await store.capture({ vaultId: 'v1', relPath: 'a.md', content: text, origin: 'app' });
      now += 1000;
    }
    expect(await texts('v1', 'a.md')).toEqual(['three', 'two']);

    now += 31 * 24 * 60 * 60 * 1000;
    await store.sweep();
    expect(await store.list('v1', 'a.md')).toEqual([]);
    expect(fs.readdirSync(path.join(root, 'v1'))).toEqual(['index.json', 'index.last.json']);
  });

  it('follows a renamed note, a renamed folder and a move to another vault', async () => {
    await store.capture({ vaultId: 'v1', relPath: 'dir/a.md', content: 'a', origin: 'app' });
    await store.capture({ vaultId: 'v1', relPath: 'dir/sub/b.md', content: 'b', origin: 'app' });
    await store.capture({ vaultId: 'v1', relPath: 'directory.md', content: 'c', origin: 'app' });

    await store.rename('v1', 'dir/a.md', 'v1', 'dir/renamed.md');
    expect(await texts('v1', 'dir/renamed.md')).toEqual(['a']);
    expect(await store.list('v1', 'dir/a.md')).toEqual([]);

    await store.rename('v1', 'dir', 'v1', 'moved');
    expect(await texts('v1', 'moved/renamed.md')).toEqual(['a']);
    expect(await texts('v1', 'moved/sub/b.md')).toEqual(['b']);
    // A sibling that merely shares the prefix is not part of the folder.
    expect(await texts('v1', 'directory.md')).toEqual(['c']);

    await store.rename('v1', 'moved/sub/b.md', 'v2', 'b.md');
    expect(await texts('v2', 'b.md')).toEqual(['b']);
    expect(await store.list('v1', 'moved/sub/b.md')).toEqual([]);
  });

  it("keeps the owner's newest version however many worker versions come after it (req-215)", async () => {
    limits = { ...limits, maxPerFile: 3 };
    await store.capture({ vaultId: 'v1', relPath: 'a.md', content: 'the owner', origin: 'save' });
    for (let i = 1; i <= 6; i++) {
      now += 1000;
      await store.capture({ vaultId: 'v1', relPath: 'a.md', content: `run ${i}`, origin: 'worker:Ben', run: `run-${i}` });
    }
    expect(await texts('v1', 'a.md')).toEqual(['run 6', 'run 5', 'the owner']);
  });

  it('keeps one version per note and run (req-215)', async () => {
    expect(await store.capture({ vaultId: 'v1', relPath: 'a.md', content: 'before', origin: 'worker:Ben', run: 'r1' })).toBe(true);
    now += 1000;
    expect(await store.capture({ vaultId: 'v1', relPath: 'a.md', content: 'between', origin: 'worker:Ben', run: 'r1' })).toBe(false);
    expect(await store.capture({ vaultId: 'v1', relPath: 'a.md', content: 'next run', origin: 'worker:Ben', run: 'r2' })).toBe(true);
    expect((await store.list('v1', 'a.md')).map((e) => e.run)).toEqual(['r2', 'r1']);
  });

  it('a move onto a path with an earlier history merges both lists instead of erasing one (req-215)', async () => {
    await store.capture({ vaultId: 'v1', relPath: 'old.md', content: 'gone note', origin: 'save' });
    now += 1000;
    await store.capture({ vaultId: 'v1', relPath: 'a.md', content: 'moved note', origin: 'save' });
    await store.rename('v1', 'a.md', 'v1', 'old.md');
    expect(await texts('v1', 'old.md')).toEqual(['moved note', 'gone note']);
    await store.capture({ vaultId: 'v2', relPath: 'b.md', content: 'in v2', origin: 'save' });
    now += 1000;
    await store.capture({ vaultId: 'v1', relPath: 'b.md', content: 'from v1', origin: 'save' });
    await store.rename('v1', 'b.md', 'v2', 'b.md');
    expect(await texts('v2', 'b.md')).toEqual(['from v1', 'in v2']);
  });

  it('finds a note regardless of path case and refuses a foreign entry id', async () => {
    await store.capture({ vaultId: 'v1', relPath: 'Notes/A.md', content: 'one', origin: 'app' });
    expect(await texts('v1', 'notes/a.md')).toEqual(['one']);
    expect(await store.read('v1', 'Notes/A.md', '../index')).toBeNull();
  });
});
