import { promises as fsp } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSingleLinkHead, readSingleLinkText } from './single-link-read';

/** Run between the look at where the path lies and the opening of the file. */
let beforeOpen: (() => Promise<void>) | null = null;

vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  return {
    ...real,
    open: async (...args: Parameters<typeof real.open>) => {
      const swap = beforeOpen;
      beforeOpen = null;
      await swap?.();
      return real.open(...args);
    },
  };
});

/** A folder on the way that becomes a junction to a closed one while the file is read. */
describe('a file whose place changes while it is read', () => {
  let root: string;
  const at = (...parts: string[]): string => path.join(root, ...parts);

  beforeEach(async () => {
    root = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), 'in-place-')));
    for (const [folder, text] of [['open', 'plain'], ['closed', 'SECRET']] as const) {
      await fsp.mkdir(at(folder));
      await fsp.writeFile(at(folder, 'x.md'), text);
    }
    await fsp.symlink(at('open'), at('way'), 'junction');
  });
  afterEach(async () => {
    beforeOpen = null;
    await fsp.unlink(at('way'));
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('gives no text of the place it changed to', async () => {
    for (const read of [() => readSingleLinkText(at('way', 'x.md')), () => readSingleLinkHead(at('way', 'x.md'), 64)]) {
      beforeOpen = async () => {
        await fsp.unlink(at('way'));
        await fsp.symlink(at('closed'), at('way'), 'junction');
      };
      await expect(read()).rejects.toMatchObject({ code: 'ESTALE' });
      await fsp.unlink(at('way'));
      await fsp.symlink(at('open'), at('way'), 'junction');
    }
  });

  it('reads a file that stays, and says of a missing one that it is missing', async () => {
    expect((await readSingleLinkText(at('way', 'x.md'))).text).toBe('plain');
    await expect(readSingleLinkText(at('way', 'none.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
