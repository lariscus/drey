import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepVersionOf } from './keep-version';

describe('keepVersionOf', () => {
  let folder: string;
  let file: string;
  const bin = new Map<string, string>();
  const trashItem = (target: string): Promise<void> => {
    bin.set(path.basename(target), fs.readFileSync(target, 'latin1'));
    fs.rmSync(target);
    return Promise.resolve();
  };

  beforeEach(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-keep-version-'));
    file = path.join(folder, 'a.ts');
    fs.writeFileSync(file, 'mine');
    bin.clear();
  });
  afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

  it('leaves the bin alone for a text the history took', async () => {
    const keepText = vi.fn(() => Promise.resolve(true));
    expect(await keepVersionOf(file, { keepText, trashItem }, folder)).toBe(true);
    expect(keepText).toHaveBeenCalledWith('mine');
    expect(bin.size).toBe(0);
  });

  it('puts any other file into the bin and leaves it in place', async () => {
    expect(await keepVersionOf(file, { keepText: () => Promise.resolve(false), trashItem }, folder)).toBe(true);
    expect(bin.get('a.ts')).toBe('mine');
    expect(fs.readdirSync(folder)).toEqual(['a.ts']);
    expect(fs.readFileSync(file, 'utf8')).toBe('mine');
  });

  it('never hands text of another encoding to the history', async () => {
    fs.writeFileSync(file, Buffer.from([0x66, 0xfc, 0x72]));
    const keepText = vi.fn(() => Promise.resolve(true));
    expect(await keepVersionOf(file, { keepText, trashItem }, folder)).toBe(true);
    expect(keepText).not.toHaveBeenCalled();
    expect(fs.readFileSync(file)).toEqual(Buffer.from([0x66, 0xfc, 0x72]));
  });

  it('says so when nothing took it, and changes nothing', async () => {
    const none = { keepText: () => Promise.resolve(false), trashItem: () => Promise.reject(new Error('no bin')) };
    expect(await keepVersionOf(file, none, folder)).toBe(false);
    expect(fs.readdirSync(folder)).toEqual(['a.ts']);
    expect(await keepVersionOf(path.join(folder, 'gone.ts'), none, folder)).toBe(true);
  });

  it('keeps nothing of a file whose folder is a file or a link by now', async () => {
    const keeper = { keepText: () => Promise.resolve(true), trashItem };
    expect(await keepVersionOf(path.join(folder, 'a.ts', 'f.md'), keeper, folder)).toBe(false);
    expect(await keepVersionOf(path.join(folder, 'a.ts', 'deep', 'f.md'), keeper, folder)).toBe(false);
    fs.mkdirSync(path.join(folder, 'real'));
    fs.symlinkSync(path.join(folder, 'real'), path.join(folder, 'link'), 'junction');
    expect(await keepVersionOf(path.join(folder, 'link', 'f.md'), keeper, folder)).toBe(false);
    expect(await keepVersionOf(path.join(folder, 'gone', 'f.md'), keeper, folder)).toBe(true);
    // The folder the vault itself is reached by may be a link.
    expect(await keepVersionOf(path.join(folder, 'link', 'f.md'), keeper, path.join(folder, 'link'))).toBe(true);
  });

  it('waits for a program that holds the place, and names the copy when it does not let go', async () => {
    const held = Object.assign(new Error('held'), { code: 'EPERM' });
    const keeper = { keepText: () => Promise.resolve(false), trashItem };
    const rename = vi.spyOn(fs.promises, 'rename').mockRejectedValueOnce(held);
    expect(await keepVersionOf(file, keeper, folder)).toBe(true);
    expect(fs.readdirSync(folder)).toEqual(['a.ts']);
    rename.mockRejectedValue(held);
    const failed = await keepVersionOf(file, keeper, folder).catch((error: unknown) => error);
    rename.mockRestore();
    const [copy] = fs.readdirSync(folder);
    expect(String(failed)).toContain(path.join(folder, copy!));
    expect(fs.readFileSync(path.join(folder, copy!), 'utf8')).toBe('mine');
  });
});
