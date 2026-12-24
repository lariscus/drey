import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../shared/i18n';
import { reviewSidecarPathFor } from '../shared/review';
import { createTempVaults, type TempVaults } from './testing/temp-vaults';

const env = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => env.userData },
  dialog: {},
  shell: {},
  BrowserWindow: { getAllWindows: () => [] },
}));

import { saveGuarded } from './external-save';
import { ExternalFileGate } from './external-open';
import { LinkRewriter } from '../shared/link-rewrite/rewriter';
import { NoteManager } from './note-manager';
import { VaultManager } from './vault-manager';

/** No writer of the app replaces a file that is not UTF-8; each refusal carries the owner's sentence. */
const BYTES = Buffer.from('Gr\u00fc\u00dfe [b](b.md)\n', 'latin1');
const REASON = i18n.t('save.other_encoding');

let vaults: TempVaults;
let vault: VaultManager;
let file: string;

beforeEach(() => {
  vaults = createTempVaults();
  env.userData = vaults.userData;
  vault = new VaultManager();
  file = path.join(vaults.a, 'old.md');
  fs.writeFileSync(file, BYTES);
});

afterEach(() => {
  vaults.dispose();
});

const untouched = (): void => expect(fs.readFileSync(file).equals(BYTES)).toBe(true);

describe('a vault note that is not UTF-8', () => {
  it('is read with its mark, and a UTF-8 note without one', async () => {
    fs.writeFileSync(path.join(vaults.a, 'new.md'), '\ufeffGr\u00fc\u00dfe\n');
    expect((await vault.readFile('old.md')).otherEncoding).toBe(true);
    expect(await vault.readFile('new.md')).not.toHaveProperty('otherEncoding');
    expect(await vault.otherEncoding('old.md', vault.resolveVaultId())).toBe(true);
    expect(await vault.otherEncoding('gone.md', vault.resolveVaultId())).toBe(false);
  });

  it('refuses the save of its tab, forced or not', async () => {
    const manager = new NoteManager(vault, { onNoteSaved: () => () => undefined, noteWritten: () => undefined, emitNoteSaved: async () => [] });
    const { content, modifiedMs } = await vault.readFile('old.md');
    const request = { path: 'old.md', body: `${content}more\n`, eol: '\n' as const, baseModifiedMs: modifiedMs };
    await expect(manager.saveNote(request)).rejects.toThrow(REASON);
    await expect(manager.saveNote({ ...request, force: true })).rejects.toThrow(REASON);
    untouched();
  });

  it('keeps its links as they are on a rename, and the rename says so', async () => {
    fs.writeFileSync(path.join(vaults.a, 'b.md'), 'b\n');
    const id = vault.resolveVaultId();
    const result = await new LinkRewriter(vault).apply({ fromRel: 'b.md', toRel: 'c.md', fromVaultId: id, toVaultId: id, buffers: [] });
    expect(result.failed).toEqual([{ path: 'old.md', reason: REASON }]);
    untouched();
  });

  it('refuses to rewrite a comment file that is not UTF-8', async () => {
    const sidecar = path.join(vaults.a, reviewSidecarPathFor('old.md'));
    fs.writeFileSync(sidecar, BYTES);
    await expect(vault.changeReviewSidecar('old.md', () => 'comments: []\n')).rejects.toThrow(REASON);
    expect(fs.readFileSync(sidecar).equals(BYTES)).toBe(true);
  });
});

describe('a vault note with a byte order mark', () => {
  it('is answered as written, to the tab and to the save hooks', async () => {
    fs.writeFileSync(file, '\ufeffold\r\n');
    const seen: string[] = [];
    const manager = new NoteManager(vault, { onNoteSaved: () => () => undefined, noteWritten: () => undefined, emitNoteSaved: async (event) => (seen.push(event.content), []) });
    const saved = await manager.saveNote({ path: 'old.md', body: 'new\n', eol: '\r\n' });
    expect(fs.readFileSync(file, 'utf-8')).toBe('\ufeffnew\r\n');
    expect(saved.content).toBe('\ufeffnew\n');
    expect(seen).toEqual(['\ufeffnew\n']);
  });
});

describe('a file outside the vaults', () => {
  const options = { maxBytes: 1024, history: null, historyKey: 'k' };

  it('that is not UTF-8 is marked when read and refuses its save', async () => {
    const outside = path.join(vaults.userData, 'outside.md');
    fs.writeFileSync(outside, BYTES);
    const gate = new ExternalFileGate(() => [], () => undefined);
    gate.admitKept(outside);
    expect((await gate.read(outside)).otherEncoding).toBe(true);
    await expect(saveGuarded({ path: outside, body: 'x', force: true }, options)).rejects.toThrow(REASON);
    expect(fs.readFileSync(outside).equals(BYTES)).toBe(true);
  });

  it('keeps its byte order mark and is answered as written', async () => {
    const outside = path.join(vaults.userData, 'outside.md');
    fs.writeFileSync(outside, '\ufeffold\r\n');
    expect((await saveGuarded({ path: outside, body: 'new\n', eol: '\r\n' }, options)).content).toBe('\ufeffnew\n');
    expect(fs.readFileSync(outside, 'utf-8')).toBe('\ufeffnew\r\n');
  });
});
