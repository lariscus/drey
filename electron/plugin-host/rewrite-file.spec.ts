import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Stand-ins for the Electron APIs the manager touches. */
const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { VaultManager } from '../vault-manager';
import { rewriteFile } from './rewrite-file';

const TARGET = { path: 'a.md', vaultId: 'v', origin: 'tags' };

let tmp = '';
let file = '';
let saves = 0;

/** Another program saves the note: a new text and a clearly newer time. */
function saveElsewhere(text: string): void {
  saves++;
  fs.writeFileSync(file, text);
  const at = new Date(Date.now() + saves * 5000);
  fs.utimesSync(file, at, at);
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-rewrite-'));
  electronMock.userData = path.join(tmp, 'user-data');
  fs.mkdirSync(electronMock.userData);
  const vault = path.join(tmp, 'vault');
  fs.mkdirSync(vault);
  file = path.join(vault, 'a.md');
  saves = 0;
  fs.writeFileSync(
    path.join(electronMock.userData, 'vault-config.json'),
    JSON.stringify({ version: 2, vaults: [{ id: 'v', name: 'Notes', path: vault }], activeVaultId: 'v' }),
  );
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('rewriteFile', () => {
  it('hands over LF text and leaves every untouched line its own ending', async () => {
    fs.writeFileSync(file, 'one\r\ntwo\nthree\r\n');
    const seen: string[] = [];
    const result = await rewriteFile(new VaultManager(), TARGET, (text) => {
      seen.push(text);
      return text.replace('two', 'TWO');
    });
    expect(seen).toEqual(['one\ntwo\nthree\n']);
    expect(result).toEqual({ kind: 'written', content: 'one\nTWO\nthree\n' });
    expect(fs.readFileSync(file, 'utf-8')).toBe('one\r\nTWO\nthree\r\n');
  });

  it('writes nothing when there is nothing to change', async () => {
    fs.writeFileSync(file, 'one\r\ntwo\n');
    await expect(rewriteFile(new VaultManager(), TARGET, () => null)).resolves.toEqual({ kind: 'unchanged' });
    expect(fs.readFileSync(file, 'utf-8')).toBe('one\r\ntwo\n');
  });

  it('computes once more from the fresh text when the note was saved in between', async () => {
    fs.writeFileSync(file, 'old\n');
    let calls = 0;
    const result = await rewriteFile(new VaultManager(), TARGET, (text) => {
      if (calls++ === 0) {
        saveElsewhere('old\nsaved elsewhere\n');
      }
      return text.replace('old', 'new');
    });
    expect(result.kind).toBe('written');
    expect(fs.readFileSync(file, 'utf-8')).toBe('new\nsaved elsewhere\n');
  });

  it('does not make a note anew that was moved away after it was read', async () => {
    fs.writeFileSync(file, 'old\n');
    const vault = new VaultManager();
    // The move lands right before the write itself, past every earlier look at the file.
    const moved: Parameters<typeof rewriteFile>[0] = {
      readFile: (rel, id) => vault.readFile(rel, id),
      writeGuarded: (rel, content, id, opts) => {
        fs.renameSync(file, `${file}.moved`);
        return vault.writeGuarded(rel, content, id, opts);
      },
    };
    await expect(rewriteFile(moved, TARGET, () => 'new\n')).rejects.toThrow(/a\.md/);
    expect(fs.existsSync(file)).toBe(false);
    expect(fs.readFileSync(`${file}.moved`, 'utf-8')).toBe('old\n');
  });

  it('refuses a file whose bytes are not UTF-8 and leaves them as they are', async () => {
    const latin1 = Buffer.from('old Gr\u00fc\u00dfe\n', 'latin1');
    fs.writeFileSync(file, latin1);
    await expect(rewriteFile(new VaultManager(), TARGET, (text) => text.replace('old', 'new'))).rejects.toThrow(/UTF-8/);
    expect(fs.readFileSync(file).equals(latin1)).toBe(true);
  });

  it('keeps a byte order mark and umlauts of a UTF-8 file', async () => {
    fs.writeFileSync(file, '\ufeffold Gr\u00fc\u00dfe\r\n');
    await rewriteFile(new VaultManager(), TARGET, (text) => text.replace('old', 'new'));
    expect(fs.readFileSync(file, 'utf-8')).toBe('\ufeffnew Gr\u00fc\u00dfe\r\n');
  });

  it('leaves the note alone when it changes under the second attempt too', async () => {
    fs.writeFileSync(file, 'old\n');
    const result = await rewriteFile(new VaultManager(), TARGET, (text) => {
      saveElsewhere(`old, saved ${saves + 1}\n`);
      return text.replace('old', 'new');
    });
    expect(result).toEqual({ kind: 'conflict' });
    expect(fs.readFileSync(file, 'utf-8')).toBe('old, saved 2\n');
  });
});
