import { describe, expect, it } from 'vitest';
import type { CopyableEntry } from '../vault-manager';
import type { FileListClipboard } from './file-list-clipboard';
import { UNSUPPORTED_FILE_LIST_CLIPBOARD } from './file-list-clipboard';
import { SystemClipboardCopier } from './system-clipboard-copier';

/** A clipboard that records what it would have written; `fail` makes the write reject. */
class FakeClipboard implements FileListClipboard {
  readonly supported = true;
  readonly writes: string[][] = [];
  constructor(private readonly fail: Error | null = null) {}
  writeFileList(paths: readonly string[]): Promise<void> {
    if (this.fail) {
      return Promise.reject(this.fail);
    }
    this.writes.push([...paths]);
    return Promise.resolve();
  }
}

/** Resolves `<vault>:<path>` to `C:\<vault>\<path>`; paths listed in `refused` are refused with their reason. */
function resolver(refused: Record<string, CopyableEntry & { kind: 'refused' }> = {}) {
  return {
    resolveCopyableEntry(relativePath: string, vaultId: string): CopyableEntry {
      return refused[relativePath] ?? { kind: 'ok', absolutePath: `C:\\${vaultId}\\${relativePath.replaceAll('/', '\\')}` };
    },
  };
}

describe('SystemClipboardCopier (req-765)', () => {
  it('writes every resolved entry in one write, across vaults', async () => {
    const clipboard = new FakeClipboard();
    const copier = new SystemClipboardCopier(resolver(), clipboard);
    const outcome = await copier.copy([
      { vaultId: 'va', relativePath: 'notes/a.md' },
      { vaultId: 'va', relativePath: 'Ordner ä' },
      { vaultId: 'vb', relativePath: 'b.pdf' },
    ]);
    expect(outcome).toEqual({ kind: 'written', count: 3 });
    expect(clipboard.writes).toEqual([['C:\\va\\notes\\a.md', 'C:\\va\\Ordner ä', 'C:\\vb\\b.pdf']]);
  });

  it('writes a path named twice once', async () => {
    const clipboard = new FakeClipboard();
    const outcome = await new SystemClipboardCopier(resolver(), clipboard).copy([
      { vaultId: 'va', relativePath: 'a.md' },
      { vaultId: 'va', relativePath: 'a.md' },
    ]);
    expect(outcome).toEqual({ kind: 'written', count: 1 });
    expect(clipboard.writes).toEqual([['C:\\va\\a.md']]);
  });

  it('refuses the whole list for one refused entry and leaves the clipboard alone', async () => {
    const clipboard = new FakeClipboard();
    const copier = new SystemClipboardCopier(resolver({ '.git': { kind: 'refused', reason: 'hidden' } }), clipboard);
    const outcome = await copier.copy([
      { vaultId: 'va', relativePath: 'a.md' },
      { vaultId: 'va', relativePath: '.git' },
    ]);
    expect(outcome).toEqual({ kind: 'refused', vaultId: 'va', relativePath: '.git', reason: 'hidden' });
    expect(clipboard.writes).toEqual([]);
  });

  it('answers failed with the message when the OS refuses the write', async () => {
    const copier = new SystemClipboardCopier(resolver(), new FakeClipboard(new Error('OpenClipboard failed')));
    expect(await copier.copy([{ vaultId: 'va', relativePath: 'a.md' }])).toEqual({
      kind: 'failed',
      message: 'OpenClipboard failed',
    });
  });

  it('answers unsupported on a platform without a file-list clipboard, resolving nothing', async () => {
    const asked: string[] = [];
    const copier = new SystemClipboardCopier(
      { resolveCopyableEntry: (p) => (asked.push(p), { kind: 'refused', reason: 'missing' }) },
      UNSUPPORTED_FILE_LIST_CLIPBOARD,
    );
    expect(await copier.copy([{ vaultId: 'va', relativePath: 'a.md' }])).toEqual({ kind: 'unsupported' });
    expect(asked).toEqual([]);
  });

  it('writes nothing for an empty list', async () => {
    const clipboard = new FakeClipboard();
    expect(await new SystemClipboardCopier(resolver(), clipboard).copy([])).toEqual({ kind: 'written', count: 0 });
    expect(clipboard.writes).toEqual([]);
  });
});
