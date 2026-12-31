import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { moveFileToBin } from './plugin-files';

describe('moveFileToBin', () => {
  let dir = '';
  beforeEach(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-bin-'))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('leaves the file where no bin takes it, and says why', async () => {
    const file = path.join(dir, 'a.jpg');
    fs.writeFileSync(file, 'x');
    expect(await moveFileToBin(file, () => Promise.reject(new Error('no bin on this drive')))).toEqual({ binned: false, reason: 'no bin on this drive' });
    expect(fs.existsSync(file)).toBe(true);
  });

  it('takes one file by its full path only', async () => {
    const trash = vi.fn(async () => undefined);
    const file = path.join(dir, 'a.jpg');
    fs.writeFileSync(file, 'x');
    for (const refused of [dir, 'a.jpg', path.join(dir, 'gone.jpg')]) {
      expect((await moveFileToBin(refused, trash)).binned).toBe(false);
    }
    expect(trash).not.toHaveBeenCalled();
    expect(await moveFileToBin(file, trash)).toEqual({ binned: true });
    expect(trash).toHaveBeenCalledWith(file);
  });
});
