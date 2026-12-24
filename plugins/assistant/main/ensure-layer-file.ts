import { mkdir, writeFile } from 'node:fs/promises';
import * as path from 'node:path';

/** req-847: a prompt layer file *Open* can open — made empty, with its folder, when it is not there; never overwritten. */
export async function ensureLayerFile(file: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, '', { flag: 'wx' }).catch((error: unknown) => {
    if ((error as { code?: unknown }).code !== 'EEXIST') {
      throw error;
    }
  });
}
