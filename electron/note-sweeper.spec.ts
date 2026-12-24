import { describe, expect, it } from 'vitest';
import type { NoteListingGaps, NoteStamp, SweptNote } from '../shared/plugin-api';
import { NoteSweeper, type NoteSweepSource } from './note-sweeper';

/** A vault in memory; counts listings and reads, can hold the listing. */
function source(files: Record<string, string>) {
  const counts = { listings: 0, reads: [] as string[] };
  let hold: Promise<void> | null = null;
  const src: NoteSweepSource = {
    searchableStats: async () => {
      counts.listings++;
      if (hold !== null) {
        await hold;
      }
      const notes = Object.keys(files)
        .sort()
        .map((path) => ({ path, mtimeMs: 1, size: files[path].length }));
      return { notes, unread: ['shut'], ignoresSome: true, isIgnored: (path) => path === 'ignored.md' };
    },
    readNoteText: async (path) => {
      counts.reads.push(path);
      if (!(path in files)) {
        throw new Error('ENOENT');
      }
      return files[path];
    },
  };
  return {
    src,
    counts,
    holdListing: (): (() => void) => {
      let release!: () => void;
      hold = new Promise<void>((resolve) => (release = resolve));
      return () => {
        hold = null;
        release();
      };
    },
  };
}

function participant(vaultId: string, wants: (path: string, stamp: NoteStamp) => boolean = () => true) {
  const taken: SweptNote[] = [];
  return { taken, request: { vaultId, wants, take: (note: SweptNote) => taken.push(note) } };
}

describe('NoteSweeper', () => {
  it('reads each note once for every plugin that asks in the same tick', async () => {
    const { src, counts } = source({ 'a.md': 'A', 'b.md': 'B' });
    const sweeper = new NoteSweeper(src);
    const tags = participant('v');
    const tasks = participant('v');
    const links = participant('v');
    const results = await Promise.all([tags, tasks, links].map((p) => sweeper.sweep(p.request)));
    expect(counts.listings).toBe(1);
    expect(counts.reads).toEqual(['a.md', 'b.md']);
    for (const p of [tags, tasks, links]) {
      expect(p.taken.map((n) => `${n.path}=${n.content}`)).toEqual(['a.md=A', 'b.md=B']);
    }
    expect(results[0]).toEqual(['a.md', 'b.md']);
  });

  it('reads only what some plugin wants, and hands it only to those', async () => {
    const { src, counts } = source({ 'a.md': 'A', 'b.md': 'B', 'c.md': 'C' });
    const sweeper = new NoteSweeper(src);
    const onlyA = participant('v', (path) => path === 'a.md');
    const onlyC = participant('v', (path) => path === 'c.md');
    await Promise.all([sweeper.sweep(onlyA.request), sweeper.sweep(onlyC.request)]);
    expect(counts.reads).toEqual(['a.md', 'c.md']);
    expect(onlyA.taken.map((n) => n.path)).toEqual(['a.md']);
    expect(onlyC.taken.map((n) => n.path)).toEqual(['c.md']);
  });

  it('gathers a request that lands mid-round into one next round', async () => {
    const vault = source({ 'a.md': 'A' });
    const sweeper = new NoteSweeper(vault.src);
    const release = vault.holdListing();
    const first = sweeper.sweep(participant('v').request);
    for (let turn = 0; turn < 10 && vault.counts.listings === 0; turn++) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(vault.counts.listings).toBe(1);
    const second = sweeper.sweep(participant('v').request);
    const third = sweeper.sweep(participant('v').request);
    release();
    await Promise.all([first, second, third]);
    expect(vault.counts.listings).toBe(2);
  });

  it('keeps vaults apart and rejects when a vault cannot be listed', async () => {
    const good = source({ 'a.md': 'A' });
    const sweeper = new NoteSweeper({
      searchableStats: (vaultId) => (vaultId === 'gone' ? Promise.reject(new Error('missing')) : good.src.searchableStats(vaultId)),
      readNoteText: good.src.readNoteText,
    });
    await expect(sweeper.sweep(participant('gone').request)).rejects.toThrow('missing');
    await expect(sweeper.sweep(participant('v').request)).resolves.toEqual(['a.md']);
  });

  it('lists an unreadable note but never takes it, and survives a throwing callback', async () => {
    const logged: string[] = [];
    const { src } = source({ 'a.md': 'A', 'b.md': 'B' });
    const sweeper = new NoteSweeper(
      { ...src, readNoteText: (path, vaultId) => (path === 'a.md' ? Promise.reject(new Error('locked')) : src.readNoteText(path, vaultId)) },
      (message) => logged.push(message),
    );
    const ok = participant('v');
    const broken = { vaultId: 'v', wants: () => true, take: () => { throw new Error('boom'); } };
    const [paths] = await Promise.all([sweeper.sweep(ok.request), sweeper.sweep(broken)]);
    expect(paths).toEqual(['a.md', 'b.md']);
    expect(ok.taken.map((n) => n.path)).toEqual(['b.md']);
    expect(logged).toHaveLength(1);
  });

  it('tells what could not be read, and not what was deleted since the listing', async () => {
    const { src } = source({ 'a.md': 'A', 'b.md': 'B', 'c.md': 'C' });
    const failures: Record<string, string> = { 'a.md': 'EBUSY', 'b.md': 'ENOENT' };
    const sweeper = new NoteSweeper({
      ...src,
      readNoteText: (path, vaultId) => (failures[path] ? Promise.reject(Object.assign(new Error(path), { code: failures[path] })) : src.readNoteText(path, vaultId)),
    });
    let gaps: NoteListingGaps | undefined;
    await sweeper.sweep({ ...participant('v').request, gaps: (found) => (gaps = found) });
    expect(gaps).toMatchObject({ unread: ['shut', 'a.md'], ignoresSome: true });
    expect(gaps?.isIgnored('ignored.md')).toBe(true);
  });
});
