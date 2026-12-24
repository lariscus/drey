import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const disk = vi.hoisted(() => ({ full: false }));
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  const writeFile: typeof real.writeFile = async (file, data, options) => {
    if (disk.full) {
      disk.full = false;
      await real.writeFile(file, String(data).slice(0, 3), options);
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    }
    return real.writeFile(file, data, options);
  };
  return { ...real, writeFile, default: { ...real, writeFile } };
});

import { NoteLocks } from '../packages/workspace/src/note-history/note-locks';
import { saveGuarded } from './external-save';

describe('saveGuarded', () => {
  let dir: string;
  let file: string;
  let kept: { origin: string; throttled: boolean | undefined }[];
  const options = () => ({
    maxBytes: 1000,
    historyKey: file,
    history: { capture: async ({ origin }: { origin: string }, how?: { throttled?: boolean }) => (kept.push({ origin, throttled: how?.throttled }), true) },
  });

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-ext-save-'));
    file = path.join(dir, 'a.md');
    fs.writeFileSync(file, 'the whole old text');
    kept = [];
  });

  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('a full disk leaves the old text in the file and is reported', async () => {
    disk.full = true;
    await expect(saveGuarded({ path: file, body: 'the new text' }, options())).rejects.toThrow('ENOSPC');
    expect(fs.readFileSync(file, 'utf8')).toBe('the whole old text');
  });

  it('of two saves made from the same text one is written, whichever comes first, and the other is a conflict', async () => {
    fs.utimesSync(file, new Date(), new Date(Date.now() - 60_000));
    const baseModifiedMs = fs.statSync(file).mtimeMs;
    const locks = new NoteLocks(path.join(dir, '.locks'));
    const texts = ['mine', 'the other'];
    const saves = await Promise.all(texts.map((body) => saveGuarded({ path: file, body, baseModifiedMs }, { ...options(), locks })));
    const written = fs.readFileSync(file, 'utf8');
    expect(texts).toContain(written);
    expect(saves.map((save) => save.conflict?.content)).toEqual(texts.map((text) => (text === written ? undefined : written)));
  });

  it('waits for whoever writes the file under the save lock, another process included, and then sees that text', async () => {
    const baseModifiedMs = fs.statSync(file).mtimeMs;
    const lockDir = path.join(dir, '.locks');
    let saving: Promise<unknown> = Promise.resolve();
    await new NoteLocks(lockDir).forFile(file, async () => {
      saving = saveGuarded({ path: file, body: 'mine', baseModifiedMs }, { ...options(), locks: new NoteLocks(lockDir) });
      await fs.promises.writeFile(file, 'from the phone');
      fs.utimesSync(file, new Date(), new Date(baseModifiedMs + 5_000));
    });
    expect(await saving).toMatchObject({ conflict: { content: 'from the phone' } });
    expect(fs.readFileSync(file, 'utf8')).toBe('from the phone');
  });

  it('keeps the text a settled conflict replaces, whatever was kept a moment ago', async () => {
    await saveGuarded({ path: file, body: 'one' }, options());
    await saveGuarded({ path: file, body: 'two', origin: 'conflict' }, options());
    expect(kept).toEqual([{ origin: 'save', throttled: true }, { origin: 'conflict', throttled: false }]);
  });
});
