import { statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RenameLinksRequest } from '../shared/ipc-api';
import { createTempVaults, type TempVaults } from './testing/temp-vaults';

const env = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => env.userData },
  dialog: {},
  shell: {},
  BrowserWindow: { getAllWindows: () => [] },
}));

import { LinkRewriter, RenameCancelledError } from '../shared/link-rewrite/rewriter';
import { VaultManager } from './vault-manager';

let vaults: TempVaults;
let vault: VaultManager;
let rewriter: LinkRewriter;

function request(fromRel: string, toRel: string, extra: Partial<RenameLinksRequest> = {}): RenameLinksRequest {
  return { fromRel, toRel, fromVaultId: 'va', toVaultId: 'va', buffers: [], ...extra };
}

beforeEach(() => {
  vaults = createTempVaults();
  env.userData = vaults.userData;
  vault = new VaultManager();
  rewriter = new LinkRewriter(vault);
});

afterEach(() => {
  vaults.dispose();
});

describe('LinkRewriter.preview', () => {
  it('says what a rename would change and touches nothing', async () => {
    vaults.put(vaults.a, 'Old.md', 'content');
    vaults.put(vaults.a, 'a.md', 'See [[Old]] and [[Old#Part|the part]].');
    vaults.put(vaults.a, 'unrelated.md', 'nothing here');

    const preview = await rewriter.preview(request('Old.md', 'New.md'));

    expect(preview).toEqual({
      files: [
        {
          path: 'a.md',
          newPath: 'a.md',
          links: 2,
          before: 'See [[Old]] and [[Old#Part|the part]].',
          after: 'See [[New]] and [[New#Part|the part]].',
        },
      ],
      assets: [],
    });
    expect(vaults.exists(vaults.a, 'Old.md')).toBe(true);
    expect(vaults.read(vaults.a, 'a.md')).toBe('See [[Old]] and [[Old#Part|the part]].');
  });
});

describe('LinkRewriter: the apply reuses its preview (D-161)', () => {
  it('reads again only the notes that changed since the preview', async () => {
    vaults.put(vaults.a, 'Old.md', 'content');
    vaults.put(vaults.a, 'a.md', 'See [[Old]].');
    vaults.put(vaults.a, 'b.md', 'Nothing.');
    vaults.put(vaults.a, 'c.md', 'Nothing yet.');
    await rewriter.preview(request('Old.md', 'New.md'));

    vaults.put(vaults.a, 'c.md', 'Now [[Old]] too, longer.');
    const reads = vi.spyOn(vault, 'readFile');
    const result = await rewriter.apply(request('Old.md', 'New.md'));

    // c.md changed and is read again; both are read once more right before
    // they are rewritten.
    expect(reads.mock.calls.map((call) => call[0])).toEqual(['c.md', 'a.md', 'c.md']);
    expect(result.written.sort()).toEqual(['a.md', 'c.md']);
    expect(vaults.read(vaults.a, 'c.md')).toBe('Now [[New]] too, longer.');
  });

  /**
   * Writes a note as a save inside the file system's time resolution
   * would (FAT32, a network drive): from then on the vault reports the
   * note's old modification time, with its true size.
   */
  const putKeepingTime = (rel: string, content: string): void => {
    const kept = statSync(join(vaults.a, rel)).mtimeMs;
    vaults.put(vaults.a, rel, content);
    utimesSync(join(vaults.a, rel), kept / 1000, kept / 1000);
    const real = vault.listMarkdownStats.bind(vault);
    vi.spyOn(vault, 'listMarkdownStats').mockImplementation(async (id) =>
      (await real(id)).map((s) => (s.path === rel ? { ...s, mtimeMs: kept } : s)),
    );
    const read = vault.readFile.bind(vault);
    vi.spyOn(vault, 'readFile').mockImplementation(async (path, id) => {
      const out = await read(path, id);
      return path === rel ? { ...out, modifiedMs: kept } : out;
    });
  };

  it('reads a note again whose size changed though its time did not (review finding 4)', async () => {
    vaults.put(vaults.a, 'Old.md', 'content');
    vaults.put(vaults.a, 'b.md', 'Nothing.');
    await rewriter.preview(request('Old.md', 'New.md'));
    putKeepingTime('b.md', 'Now [[Old]] here.');

    const result = await rewriter.apply(request('Old.md', 'New.md'));

    expect(result.written).toEqual(['b.md']);
    expect(vaults.read(vaults.a, 'b.md')).toBe('Now [[New]] here.');
  });

  it('never writes a reused text over a save the stamp could not see (review finding 4)', async () => {
    vaults.put(vaults.a, 'Old.md', 'content');
    vaults.put(vaults.a, 'a.md', 'See [[Old]]. x');
    await rewriter.preview(request('Old.md', 'New.md'));
    putKeepingTime('a.md', 'See [[Old]]. y');

    await rewriter.apply(request('Old.md', 'New.md'));

    expect(vaults.read(vaults.a, 'a.md')).toBe('See [[New]]. y');
  });

  it('reads every note when no preview came first', async () => {
    vaults.put(vaults.a, 'Old.md', 'content');
    vaults.put(vaults.a, 'a.md', 'See [[Old]].');
    const reads = vi.spyOn(vault, 'readFile');
    await rewriter.apply(request('Old.md', 'New.md'));
    expect(reads.mock.calls.map((call) => call[0]).sort()).toEqual(['Old.md', 'a.md', 'a.md']);
  });
});

describe('LinkRewriter: progress and cancel (req-792)', () => {
  const watching = (cancelAt: { phase: 'checking' | 'updating'; done: number } | null = null) => {
    const seen: string[] = [];
    let cancel = false;
    return {
      seen,
      watch: {
        progress: (phase: 'checking' | 'updating', done: number, total: number) => {
          seen.push(`${phase} ${done}/${total}`);
          if (cancelAt !== null && phase === cancelAt.phase && done === cancelAt.done) {
            cancel = true;
          }
        },
        cancelled: () => cancel,
      },
    };
  };

  it('counts each note read, then each note written', async () => {
    vaults.put(vaults.a, 'Old.md', 'content');
    vaults.put(vaults.a, 'a.md', 'See [[Old]].');
    vaults.put(vaults.a, 'b.md', 'Nothing.');
    const { seen, watch } = watching();
    await rewriter.apply(request('Old.md', 'New.md'), watch);
    expect(seen).toEqual(['checking 1/3', 'checking 2/3', 'checking 3/3', 'updating 1/1']);
  });

  it('a cancel while checking leaves the vault untouched', async () => {
    vaults.put(vaults.a, 'Old.md', 'content');
    vaults.put(vaults.a, 'a.md', 'See [[Old]].');
    const { watch } = watching({ phase: 'checking', done: 1 });
    await expect(rewriter.apply(request('Old.md', 'New.md'), watch)).rejects.toBeInstanceOf(RenameCancelledError);
    expect(vaults.exists(vaults.a, 'Old.md')).toBe(true);
    expect(vaults.read(vaults.a, 'a.md')).toBe('See [[Old]].');
    const preview = watching({ phase: 'checking', done: 1 });
    await expect(rewriter.preview(request('Old.md', 'New.md'), preview.watch)).rejects.toBeInstanceOf(RenameCancelledError);
  });

  it('a cancel once writing began is not honoured: the rewrite completes', async () => {
    vaults.put(vaults.a, 'Old.md', 'content');
    vaults.put(vaults.a, 'a.md', 'See [[Old]].');
    vaults.put(vaults.a, 'b.md', 'And [[Old]].');
    const { watch } = watching({ phase: 'updating', done: 1 });
    const result = await rewriter.apply(request('Old.md', 'New.md'), watch);
    expect(result.written.sort()).toEqual(['a.md', 'b.md']);
    expect(vaults.read(vaults.a, 'b.md')).toBe('And [[New]].');
  });
});

describe('LinkRewriter.apply', () => {
  it('renames the note and rewrites the notes that link to it', async () => {
    vaults.put(vaults.a, 'Old.md', 'content');
    vaults.put(vaults.a, 'sub/a.md', 'See [[Old]].');
    vaults.put(vaults.a, 'b.md', 'Nothing.');

    const result = await rewriter.apply(request('Old.md', 'New.md'));

    expect(result).toEqual({ path: 'New.md', written: ['sub/a.md'], buffers: [], assets: [], failed: [] });
    expect(vaults.read(vaults.a, 'New.md')).toBe('content');
    expect(vaults.exists(vaults.a, 'Old.md')).toBe(false);
    expect(vaults.read(vaults.a, 'sub/a.md')).toBe('See [[New]].');
    expect(vaults.read(vaults.a, 'b.md')).toBe('Nothing.');
  });

  it('keeps the line endings of a note it rewrites', async () => {
    vaults.put(vaults.a, 'Old.md');
    vaults.put(vaults.a, 'win.md', 'line one\r\n[[Old]]\r\nline three\r\n');

    await rewriter.apply(request('Old.md', 'New.md'));

    expect(vaults.read(vaults.a, 'win.md')).toBe('line one\r\n[[New]]\r\nline three\r\n');
  });

  it('plans against an unsaved buffer and hands the patch back instead of writing', async () => {
    vaults.put(vaults.a, 'Old.md');
    vaults.put(vaults.a, 'open.md', 'saved text without a link');

    const result = await rewriter.apply(
      request('Old.md', 'New.md', { buffers: [{ path: 'open.md', content: 'unsaved: [[Old]]' }] }),
    );

    expect(result.written).toEqual([]);
    expect(result.buffers).toEqual([
      { path: 'open.md', replacements: [{ kind: 'wikilink', bracketed: false, target: 'Old', text: 'New' }] },
    ]);
    expect(vaults.read(vaults.a, 'open.md')).toBe('saved text without a link');
  });

  it('names a note that could not be read, before and after the rename, and takes no file away from it', async () => {
    vaults.put(vaults.a, 'x/Old.md', '![](p.png)');
    vaults.put(vaults.a, 'x/p.png', 'png');
    vaults.put(vaults.a, 'broken.md', '![](x/p.png)');
    const read = vault.readFile.bind(vault);
    vi.spyOn(vault, 'readFile').mockImplementation((path, ...rest) =>
      path === 'broken.md' ? Promise.reject(new Error('EPERM')) : read(path, ...rest),
    );

    expect((await rewriter.preview(request('x/Old.md', 'y/Old.md'))).unread).toEqual(['broken.md']);
    const result = await rewriter.apply(request('x/Old.md', 'y/Old.md'));
    expect(result.failed).toEqual([{ path: 'broken.md', reason: expect.stringContaining('could not be read') }]);
    expect(vaults.exists(vaults.a, 'x/p.png')).toBe(true);
  });

  it('goes on over a note whose links cannot be read, open in a tab or not, and names it', async () => {
    const nested = `${'!['.repeat(20_000)}[x](Old.md)${'](p.png)'.repeat(20_000)}`;
    vaults.put(vaults.a, 'Old.md', '');
    vaults.put(vaults.a, 'a.md', '[[Old]]');
    vaults.put(vaults.a, 'nested.md', nested);
    vaults.put(vaults.a, 'open.md', '');
    const rename = request('Old.md', 'New.md', { buffers: [{ path: 'open.md', content: nested }] });

    expect((await rewriter.preview(rename)).unread?.sort()).toEqual(['nested.md', 'open.md']);
    const result = await rewriter.apply(rename);
    expect(result.failed.map(({ path }) => path).sort()).toEqual(['nested.md', 'open.md']);
    expect(result.failed[0].reason).toContain('links in it were not checked');
    expect(result.written).toEqual(['a.md']);
    expect(vaults.read(vaults.a, 'a.md')).toBe('[[New]]');
    expect(vaults.read(vaults.a, 'nested.md')).toBe(nested);
  });

  it('names an attachment whose place is taken in the other vault', async () => {
    vaults.put(vaults.a, 'n.md', '![](attachments/x.png)');
    vaults.put(vaults.a, 'attachments/x.png', 'mine');
    vaults.put(vaults.b, 'attachments/x.png', 'foreign');
    const preview = await rewriter.preview(request('n.md', 'n.md', { toVaultId: 'vb' }));
    expect(preview.taken).toEqual([{ from: 'attachments/x.png', to: 'attachments/x.png' }]);
  });

  it('reports the moved note under its new path when its own links change', async () => {
    vaults.put(vaults.a, 'a/n.md', '![pic](attachments/x.png)');
    vaults.put(vaults.a, 'a/other.md', '![pic](attachments/x.png)');
    vaults.put(vaults.a, 'a/attachments/x.png', 'png');

    const result = await rewriter.apply(request('a/n.md', 'b/deep/n.md'));

    // The picture is shared, so it stays and the moved note points back at it.
    expect(result.written).toEqual(['b/deep/n.md']);
    expect(result.assets).toEqual([]);
    expect(vaults.read(vaults.a, 'b/deep/n.md')).toBe('![pic](../../a/attachments/x.png)');
    expect(vaults.exists(vaults.a, 'a/attachments/x.png')).toBe(true);
  });

  it('takes along the attachments only the moved note uses and tidies the empty folder', async () => {
    vaults.put(vaults.a, 'a/n.md', '![](attachments/x.png)');
    vaults.put(vaults.a, 'a/attachments/x.png', 'png');

    const result = await rewriter.apply(request('a/n.md', 'b/n.md'));

    expect(result.assets).toEqual([{ kind: 'move', from: 'a/attachments/x.png', to: 'b/attachments/x.png' }]);
    expect(result.failed).toEqual([]);
    expect(vaults.read(vaults.a, 'b/attachments/x.png')).toBe('png');
    expect(vaults.exists(vaults.a, 'a/attachments')).toBe(false);
    expect(vaults.read(vaults.a, 'b/n.md')).toBe('![](attachments/x.png)');
  });

  it('moves a note into another vault: its own attachment moves, a shared one is copied', async () => {
    vaults.put(vaults.a, 'a/n.md', '![](attachments/x.png) ![](attachments/s.png)');
    vaults.put(vaults.a, 'a/other.md', '![](attachments/s.png)');
    vaults.put(vaults.a, 'a/attachments/x.png', 'x');
    vaults.put(vaults.a, 'a/attachments/s.png', 's');
    vaults.put(vaults.b, 'inbox/readme.md');

    const result = await rewriter.apply(request('a/n.md', 'inbox/n.md', { toVaultId: 'vb' }));

    expect(result.path).toBe('inbox/n.md');
    expect(result.failed).toEqual([]);
    expect(result.assets).toEqual([
      { kind: 'move', from: 'a/attachments/x.png', to: 'inbox/attachments/x.png' },
      { kind: 'copy', from: 'a/attachments/s.png', to: 'inbox/attachments/s.png' },
    ]);
    expect(vaults.exists(vaults.b, 'inbox/n.md')).toBe(true);
    expect(vaults.read(vaults.b, 'inbox/attachments/x.png')).toBe('x');
    expect(vaults.read(vaults.b, 'inbox/attachments/s.png')).toBe('s');
    expect(vaults.exists(vaults.a, 'a/n.md')).toBe(false);
    expect(vaults.exists(vaults.a, 'a/attachments/x.png')).toBe(false);
    expect(vaults.read(vaults.a, 'a/attachments/s.png')).toBe('s');
  });

  describe('an attachment that cannot go along', () => {
    /** Every move and copy of `name` is refused from now on. */
    function hold(name: string): void {
      const renameEntry = vault.renameEntry.bind(vault);
      const refused = (rel: string): boolean => rel.endsWith(name);
      vi.spyOn(vault, 'renameEntry').mockImplementation((from, ...rest) => (refused(from) ? Promise.reject(new Error('held')) : renameEntry(from, ...rest)));
    }

    it('keeps its link: it leads to where the file stayed', async () => {
      vaults.put(vaults.a, 'a/n.md', '![](attachments/x.png) ![](attachments/y.png)');
      vaults.put(vaults.a, 'a/attachments/x.png', 'x');
      vaults.put(vaults.a, 'a/attachments/y.png', 'y');
      hold('x.png');

      const result = await rewriter.apply(request('a/n.md', 'b/n.md'));

      expect(vaults.read(vaults.a, 'b/n.md')).toBe('![](../a/attachments/x.png) ![](attachments/y.png)');
      expect(vaults.read(vaults.a, 'b/attachments/y.png')).toBe('y');
      expect(result.written).toEqual(['b/n.md']);
      expect(result.failed).toEqual([{ path: 'a/attachments/x.png', reason: 'held' }]);
    });

    it('hands the new link to an unsaved tab too', async () => {
      vaults.put(vaults.a, 'a/n.md', 'old');
      vaults.put(vaults.a, 'a/attachments/x.png', 'x');
      hold('x.png');
      const result = await rewriter.apply(request('a/n.md', 'b/n.md', { buffers: [{ path: 'a/n.md', content: '![](attachments/x.png)' }] }));
      expect(result.buffers).toEqual([{ path: 'b/n.md', replacements: [expect.objectContaining({ target: 'attachments/x.png', text: '../a/attachments/x.png' })] }]);
    });

    it('is named with the note whose link is dead when the note went to another vault', async () => {
      vaults.put(vaults.a, 'a/n.md', '![](attachments/x.png)');
      vaults.put(vaults.a, 'a/attachments/x.png', 'x');
      vaults.put(vaults.b, 'inbox/readme.md');
      hold('x.png');
      const result = await rewriter.apply(request('a/n.md', 'inbox/n.md', { toVaultId: 'vb' }));
      expect(result.failed).toEqual([{ path: 'a/attachments/x.png', reason: 'held; the link to it is dead now in inbox/n.md' }]);
    });
  });

  it('carries on when one note cannot be written, and says which', async () => {
    vaults.put(vaults.a, 'Old.md');
    vaults.put(vaults.a, 'a.md', '[[Old]]');
    vaults.put(vaults.a, 'b.md', '[[Old]]');
    const writeFile = vault.writeFile.bind(vault);
    vi.spyOn(vault, 'writeFile').mockImplementation((rel, ...rest) =>
      rel === 'a.md' ? Promise.reject(new Error('file is locked')) : writeFile(rel, ...rest),
    );

    const result = await rewriter.apply(request('Old.md', 'New.md'));

    expect(result.path).toBe('New.md');
    expect(result.written).toEqual(['b.md']);
    expect(result.failed).toEqual([{ path: 'a.md', reason: 'file is locked' }]);
    expect(vaults.read(vaults.a, 'a.md')).toBe('[[Old]]');
  });

  it('changes no link when the rename itself is refused', async () => {
    vaults.put(vaults.a, 'Old.md');
    vaults.put(vaults.a, 'Taken.md');
    vaults.put(vaults.a, 'a.md', '[[Old]]');

    await expect(rewriter.apply(request('Old.md', 'Taken.md'))).rejects.toThrow('Already exists');
    expect(vaults.read(vaults.a, 'a.md')).toBe('[[Old]]');
  });

  it('takes no attachment away from notes in a folder that could not be read', async () => {
    vaults.put(vaults.a, 'notes/A.md', '![](img/p.png)');
    vaults.put(vaults.a, 'notes/img/p.png', 'png');
    vaults.put(vaults.a, 'shut/B.md', '![](../notes/img/p.png)');
    const real = vault.listFiles.bind(vault);
    vi.spyOn(vault, 'listFiles').mockImplementation(async (id) =>
      (await real(id)).map((entry) => (entry.name === 'shut' ? { ...entry, children: [], unreadable: true } : entry)),
    );

    await rewriter.apply(request('notes/A.md', 'other/A.md'));
    expect(vaults.exists(vaults.a, 'notes/img/p.png')).toBe(true);
    expect(vaults.read(vaults.a, 'other/A.md')).toBe('![](../notes/img/p.png)');
  });

  it('names a folder that could not be read: links in it may still lead to the old name', async () => {
    vaults.put(vaults.a, 'Old.md');
    vaults.put(vaults.a, 'a.md', '[[Old]]');
    const real = vault.listFiles.bind(vault);
    vi.spyOn(vault, 'listFiles').mockImplementation(async (id) => [...(await real(id)), { name: 'shut', relativePath: 'shut', type: 'directory', children: [], unreadable: true }]);

    const result = await rewriter.apply(request('Old.md', 'New.md'));
    expect(result.written).toEqual(['a.md']);
    expect(result.failed.map(({ path }) => path)).toEqual(['shut']);
  });
});
