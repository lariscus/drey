import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GuardedNoteWriter } from './guarded-note-writer';
import { NoteHistoryStore } from './note-history-store';
import { assertUtf8File } from './other-encoding';

/** The guarded write never replaces a file whose text was read with letters lost, and keeps a byte order mark. */
const WINDOWS_1252 = Buffer.from([0x47, 0x72, 0xfc, 0xdf, 0x65, 0x0d, 0x0a]);
const UTF_16_LE = Buffer.from('\ufeffGr\u00fc\u00dfe\r\n', 'utf16le');
const UTF_16_BE = Buffer.from(UTF_16_LE).swap16();

let root: string;
let file: string;
let writer: GuardedNoteWriter;
let history: NoteHistoryStore;

const replace = (target: string, text: string): Promise<void> => fs.promises.writeFile(target, text, 'utf8');
const place = { vaultId: 'va', relPath: 'note.md' };

beforeEach(() => {
  root = fs.mkdtempSync(path.join(tmpdir(), 'drey-encoding-'));
  file = path.join(root, 'note.md');
  history = new NoteHistoryStore({ root: path.join(root, 'history'), limits: () => ({ enabled: true, keepDays: 30, maxPerFile: 50 }), replace });
  writer = new GuardedNoteWriter({ history, replace });
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('a file that is not UTF-8', () => {
  it.each([
    ['Windows-1252', WINDOWS_1252],
    ['UTF-16 LE', UTF_16_LE],
    ['UTF-16 BE', UTF_16_BE],
  ])('keeps its bytes when a save of its %s text comes', async (_name, bytes) => {
    fs.writeFileSync(file, bytes);
    const baseMtime = fs.statSync(file).mtimeMs;
    const text = `${fs.readFileSync(file, 'utf-8')}one more line\n`;
    await expect(writer.write({ file, text, history: place, origin: 'save', baseMtime })).rejects.toMatchObject({ code: 'other_encoding' });
    expect(fs.readFileSync(file).equals(bytes)).toBe(true);
    expect(await history.list('va', 'note.md')).toEqual([]);
  });

  it('is refused before the conflict check and for a forced write alike', async () => {
    fs.writeFileSync(file, WINDOWS_1252);
    await expect(writer.write({ file, text: 'x', origin: 'save', baseMtime: 1 })).rejects.toMatchObject({ code: 'other_encoding' });
    await expect(writer.write({ file, text: 'x', origin: 'conflict' })).rejects.toMatchObject({ code: 'other_encoding' });
    expect(await writer.write({ file, text: 'x', origin: 'save', mustBeNew: true })).toEqual({ kind: 'exists' });
    expect(fs.readFileSync(file).equals(WINDOWS_1252)).toBe(true);
  });
});

describe('the check of a file another program holds for a moment', () => {
  const held = (): Error => Object.assign(new Error('EBUSY'), { code: 'EBUSY' });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads again, and gives up with the error when the file stays held', async () => {
    fs.writeFileSync(file, WINDOWS_1252);
    const read = vi.spyOn(fs.promises, 'readFile').mockRejectedValueOnce(held()).mockRejectedValueOnce(held());
    await expect(assertUtf8File(file)).rejects.toMatchObject({ code: 'other_encoding' });
    expect(read).toHaveBeenCalledTimes(3);
    read.mockRejectedValue(held());
    await expect(assertUtf8File(file)).rejects.toMatchObject({ code: 'EBUSY' });
  });
});

describe('a UTF-8 file with a byte order mark', () => {
  it.each(['\ufeffnew Gr\u00fc\u00dfe\n', 'new Gr\u00fc\u00dfe\n'])('keeps exactly one mark whether the new text has it or not', async (text) => {
    fs.writeFileSync(file, '\ufeffold\n');
    expect(await writer.write({ file, text, origin: 'save' })).toMatchObject({ kind: 'written', text: '\ufeffnew Gr\u00fc\u00dfe\n' });
    expect(fs.readFileSync(file, 'utf-8')).toBe('\ufeffnew Gr\u00fc\u00dfe\n');
  });

  it('gives no mark to a file without one', async () => {
    fs.writeFileSync(file, 'old\n');
    await writer.write({ file, text: 'new\n', origin: 'save' });
    expect(fs.readFileSync(file, 'utf-8')).toBe('new\n');
  });
});
