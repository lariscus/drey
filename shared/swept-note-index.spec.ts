import { describe, expect, it, vi } from 'vitest';
import type { NoteStamp, NoteSweepRequest } from './plugin-api';
import { SweptNoteIndex } from './swept-note-index';

/** A vault whose stamps the spec sets; counts what the index asks to read. */
function vault(initial: Record<string, string>) {
  const files = new Map(Object.entries(initial));
  const stamps = new Map<string, NoteStamp>([...files.keys()].map((p) => [p, { mtimeMs: 1, size: 1 }]));
  const reads: string[] = [];
  let gate: Promise<void> | null = null;
  const sweep = async (request: NoteSweepRequest): Promise<readonly string[]> => {
    const paths = [...files.keys()].sort();
    for (const path of paths) {
      const stamp = stamps.get(path)!;
      if (!request.wants(path, stamp)) {
        continue;
      }
      reads.push(path);
      const content = files.get(path)!;
      if (gate !== null) {
        await gate;
      }
      request.take({ path, content, stamp });
    }
    return paths;
  };
  return {
    sweep,
    reads,
    write(path: string, content: string, mtimeMs: number): void {
      files.set(path, content);
      stamps.set(path, { mtimeMs, size: content.length });
    },
    remove(path: string): void {
      files.delete(path);
      stamps.delete(path);
    },
    gateReads(): () => void {
      let open!: () => void;
      gate = new Promise<void>((resolve) => (open = resolve));
      return () => {
        gate = null;
        open();
      };
    },
  };
}

function index(v: ReturnType<typeof vault>, includes: (path: string) => boolean = () => true): SweptNoteIndex<string> {
  return new SweptNoteIndex({ vaultId: 'v', sweep: v.sweep, parse: (_path, content) => content.toUpperCase(), includes });
}

const entries = (i: SweptNoteIndex<string>): string[] => [...i.records()].map(([p, r]) => `${p}=${r}`);

describe('SweptNoteIndex', () => {
  it('reads every note on the first round and only changed notes after', async () => {
    const v = vault({ 'a.md': 'a', 'b.md': 'b', 'c.md': 'c' });
    const i = index(v);
    await i.requestRebuild();
    expect(v.reads).toEqual(['a.md', 'b.md', 'c.md']);
    v.reads.length = 0;
    await i.requestRebuild();
    expect(v.reads).toEqual([]);
    v.write('b.md', 'b2', 2);
    v.remove('c.md');
    v.write('d.md', 'd', 3);
    await i.requestRebuild();
    expect(v.reads).toEqual(['b.md', 'd.md']);
    expect(entries(i)).toEqual(['a.md=A', 'b.md=B2', 'd.md=D']);
    expect(i.paths()).toEqual(['a.md', 'b.md', 'd.md']);
  });

  it('keeps notes out of scope out, and reads one once it comes into scope', async () => {
    const v = vault({ 'templates/t.md': 't', 'n.md': 'n' });
    let excluded = 'templates/';
    const i = index(v, (path) => !path.startsWith(excluded));
    await i.requestRebuild();
    expect(entries(i)).toEqual(['n.md=N']);
    expect(i.paths()).toEqual(['n.md', 'templates/t.md']);
    excluded = 'none/';
    await i.requestRebuild();
    expect(entries(i)).toEqual(['n.md=N', 'templates/t.md=T']);
  });

  it('re-reads a saved note on the next round, its stamp being unknown', async () => {
    const v = vault({ 'a.md': 'a' });
    const i = index(v);
    await i.requestRebuild();
    i.reindexFile('a.md', 'saved');
    expect(entries(i)).toEqual(['a.md=SAVED']);
    v.reads.length = 0;
    v.write('a.md', 'saved', 1);
    await i.requestRebuild();
    expect(v.reads).toEqual(['a.md']);
  });

  it('lets a save or a delete during a round beat the round’s older read', async () => {
    const v = vault({ 'a.md': 'old', 'b.md': 'b' });
    const i = index(v);
    const open = v.gateReads();
    const round = i.requestRebuild();
    await new Promise((resolve) => setTimeout(resolve, 0));
    i.reindexFile('a.md', 'new');
    i.removeFile('b.md');
    open();
    await round;
    expect(entries(i)).toEqual(['a.md=NEW']);
  });

  it('a note deleted after the round took it stays gone (review finding 1)', async () => {
    let open!: () => void;
    const held = new Promise<void>((resolve) => (open = resolve));
    const stamp = { mtimeMs: 1, size: 1 };
    const i = new SweptNoteIndex<string>({
      vaultId: 'v',
      sweep: async (request) => {
        request.take({ path: 'a.md', content: 'a', stamp });
        await held; // still reading the later notes
        request.take({ path: 'b.md', content: 'b', stamp });
        return ['a.md', 'b.md'];
      },
      parse: (_p, c) => c,
      includes: () => true,
    });
    const round = i.requestRebuild();
    await Promise.resolve();
    i.removeFile('a.md');
    open();
    await round;
    expect(entries(i)).toEqual(['b.md=b']);
    expect(i.paths()).toEqual(['b.md']);
  });

  it('a forced round reads every note again, stamps or not (review finding 6a)', async () => {
    const v = vault({ 'a.md': 'a', 'b.md': 'b' });
    const i = index(v);
    await i.requestRebuild();
    v.write('a.md', 'x', 1); // an outside edit that kept the time and the size
    v.reads.length = 0;
    await i.requestRebuild();
    expect(entries(i)).toEqual(['a.md=A', 'b.md=B']);
    await i.requestRebuild({ force: true });
    expect(v.reads).toEqual(['a.md', 'b.md']);
    expect(entries(i)).toEqual(['a.md=X', 'b.md=B']);
    v.reads.length = 0;
    await i.requestRebuild();
    expect(v.reads).toEqual([]);
  });

  it('keeps the index as it was when the vault cannot be listed', async () => {
    const v = vault({ 'a.md': 'a' });
    let fail = false;
    const i = new SweptNoteIndex<string>({
      vaultId: 'v',
      sweep: (request) => (fail ? Promise.reject(new Error('gone')) : v.sweep(request)),
      parse: (_p, c) => c,
      includes: () => true,
    });
    await i.requestRebuild();
    fail = true;
    await i.requestRebuild();
    expect(entries(i)).toEqual(['a.md=a']);
  });
});

describe('SweptNoteIndex line ends', () => {
  it('hands the parser LF text, from a round and from a reindex', async () => {
    const v = vault({ 'a.md': '# A\r\n- [ ] one\r\n' });
    const swept = new SweptNoteIndex({ vaultId: 'v', sweep: v.sweep, parse: (_path, content) => content, includes: () => true });
    await swept.requestRebuild();
    expect(swept.records().get('a.md')).toBe('# A\n- [ ] one\n');
    swept.reindexFile('a.md', 'two\r\n');
    expect(swept.records().get('a.md')).toBe('two\n');
  });
});

describe('SweptNoteIndex before its first round', () => {
  it('is building until a round went through, and starts one when waited for', async () => {
    const v = vault({ 'a.md': 'a' });
    const i = index(v);
    i.reindexFile('b.md', 'b');
    expect(i.state).toBe('building');
    const open = v.gateReads();
    const waited = i.ready();
    expect(i.state).toBe('building');
    open();
    expect(await waited).toBe(true);
    expect(i.state).toBe('ready');
    expect(entries(i)).toContain('a.md=A');
    v.reads.length = 0;
    expect(await i.ready()).toBe(true);
    expect(v.reads).toEqual([]);
  });

  it('says so when the vault cannot be listed, and tries again when waited for again', async () => {
    let fails = true;
    const i = new SweptNoteIndex({
      vaultId: 'v',
      sweep: async () => (fails ? Promise.reject(new Error('gone')) : []),
      parse: () => '',
      includes: () => true,
    });
    expect(await i.ready()).toBe(false);
    expect(i.state).toBe('failed');
    fails = false;
    expect(await i.ready()).toBe(true);
    expect(i.state).toBe('ready');
  });
});

describe('SweptNoteIndex and what a round could not read', () => {
  /** A round over `files` that reports `gaps`; it fails while `fails` is set. */
  function gappy(files: Record<string, string>) {
    const world = { files, unread: [] as string[], ignored: [] as string[], fails: false };
    const sweep = async (request: NoteSweepRequest): Promise<readonly string[]> => {
      if (world.fails) {
        throw new Error('EPERM');
      }
      const paths = Object.keys(world.files).sort();
      for (const path of paths) {
        const stamp = { mtimeMs: 1, size: world.files[path]!.length };
        if (request.wants(path, stamp)) {
          request.take({ path, content: world.files[path]!, stamp });
        }
      }
      request.gaps?.({ unread: world.unread, ignoresSome: world.ignored.length > 0, isIgnored: (path) => world.ignored.includes(path) });
      return paths;
    };
    const i = new SweptNoteIndex({ vaultId: 'v', sweep, parse: (_path: string, content: string) => content.toUpperCase(), includes: () => true });
    return { world, i };
  }

  it('keeps the known notes of a folder it cannot look into, until it can again', async () => {
    const { world, i } = gappy({ 'a.md': 'a', 'shut/b.md': 'b', 'shutter.md': 's' });
    await i.requestRebuild();
    world.files = { 'a.md': 'a' };
    world.unread = ['shut'];
    await i.requestRebuild();
    expect(entries(i)).toEqual(['a.md=A', 'shut/b.md=B']);
    expect(i.unread).toEqual(['shut']);
    world.unread = [];
    await i.requestRebuild();
    expect(entries(i)).toEqual(['a.md=A']);
  });

  it('keeps the known notes of many unread folders without comparing each with each', async () => {
    const paths = Array.from({ length: 1000 }, (_, at) => `d${at % 200}/n${at}.md`);
    const { world, i } = gappy(Object.fromEntries(paths.map((path) => [path, 'x'])));
    await i.requestRebuild();
    world.files = {};
    world.unread = Array.from({ length: 200 }, (_, at) => `d${at}`);
    const compared = vi.spyOn(String.prototype, 'startsWith');
    await i.requestRebuild();
    const calls = compared.mock.calls.length;
    compared.mockRestore();
    expect(i.paths()).toHaveLength(1000);
    expect(calls).toBeLessThan(10_000);
  });

  it('keeps everything and says so when the vault cannot be listed any more', async () => {
    const { world, i } = gappy({ 'a.md': 'a' });
    await i.requestRebuild();
    world.fails = true;
    await i.requestRebuild();
    expect(entries(i)).toEqual(['a.md=A']);
    expect(i.unread).toEqual(['']);
  });

  it('takes no saved note that git ignores', async () => {
    const { world, i } = gappy({ 'a.md': 'a' });
    world.ignored = ['tmp/x.md'];
    await i.requestRebuild();
    i.reindexFile('tmp/x.md', 'x');
    i.reindexFile('b.md', 'b');
    expect(entries(i)).toEqual(['a.md=A', 'b.md=B']);
    expect(i.ignoresSome).toBe(true);
  });

  it('counts a note that was saved since as read', async () => {
    const { world, i } = gappy({ 'a.md': 'a' });
    world.unread = ['b.md'];
    await i.requestRebuild();
    i.reindexFile('b.md', 'b');
    expect(i.unread).toEqual([]);
  });
});
