import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { writePluginZip } from '../../../test-support/plugin-zip';
import { sha256 } from '../../../test-support/voice-hosts';
import { localDescription } from './model-folder';
import { unpackProgram } from './program-file';
import { DESCRIPTIONS } from './voice-descriptions';
import { mayFetch } from '../../../shared/node/file-loader';
import { installableOn, VOICE_LIST, type ListedProgram } from './voice-list';

describe('the list', () => {
  const files = [VOICE_LIST.program.archive, ...VOICE_LIST.languages.de.files, ...VOICE_LIST.languages.en.files];

  it('names each file by a fixed version, its size and its checksum', () => {
    for (const { url, bytes, sha256: sum, name } of files) {
      expect(mayFetch(url, VOICE_LIST.hosts), url).toBe(true);
      expect(url).toMatch(/\/v4\.0\.1\/|\/resolve\/[0-9a-f]{40}\//);
      expect([Number.isInteger(bytes), /^[0-9a-f]{64}$/.test(sum), path.basename(name)]).toEqual([true, true, name]);
    }
    expect(new Set(files.map(({ sha256: sum }) => sum)).size).toBe(files.length);
  });

  it.each(['de', 'en'] as const)('describes the model of %s with its own files and no address', (language) => {
    const { text, files: named } = localDescription(DESCRIPTIONS[language], '/voice');
    const listed = VOICE_LIST.languages[language].files.map(({ name }) => name);
    expect(new Set(named)).toEqual(new Set(['model.safetensors', 'tokenizer.json']));
    expect(named.every((name) => listed.includes(name))).toBe(true);
    expect(VOICE_LIST.languages[language].voices.every(({ id }) => listed.includes(`${id}.safetensors`))).toBe(true);
    expect(text).not.toContain('://');
  });

  it('is for Windows on an ordinary processor', () => {
    expect([installableOn('win32', 'x64'), installableOn('win32', 'arm64'), installableOn('linux', 'x64')]).toEqual([true, false, false]);
  });
});

describe('the program in its archive', () => {
  const PROGRAM = Buffer.from('the program');
  const LISTED: ListedProgram = { ...VOICE_LIST.program, entry: 'pocket/pocket-tts.exe', bytes: PROGRAM.length, sha256: sha256(PROGRAM) };
  let root: string;
  let count = 0;
  const unpack = async (files: Record<string, Buffer>): Promise<boolean> => {
    const zip = writePluginZip(path.join(root, `${++count}.zip`), files);
    return unpackProgram(zip, LISTED, path.join(root, `${count}.exe`));
  };

  beforeAll(async () => void (root = await mkdtemp(path.join(tmpdir(), 'drey-unpack-'))));
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('is taken by its name; nothing else is, whatever path it has', async () => {
    expect(await unpack({ '../evil.exe': PROGRAM, 'C:/evil.exe': PROGRAM, 'pocket/pocket-tts.exe': PROGRAM })).toBe(true);
    expect(await unpack({ '../pocket/pocket-tts.exe': PROGRAM })).toBe(false);
  });

  it('is refused when it is another or larger one, or no zip at all', async () => {
    expect(await unpack({ 'pocket/pocket-tts.exe': Buffer.from('the PROGRAM') })).toBe(false);
    expect(await unpack({ 'pocket/pocket-tts.exe': Buffer.alloc(1_000) })).toBe(false);
    await writeFile(path.join(root, 'no.zip'), 'no zip');
    expect(await unpackProgram(path.join(root, 'no.zip'), LISTED, path.join(root, 'no.exe'))).toBe(false);
  });
});
