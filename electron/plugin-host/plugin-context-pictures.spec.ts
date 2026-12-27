import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PICTURE_MAX_BYTES, type PictureMaker, type Sight } from '../../shared/pictures';
import { LlmTaskRegistry } from '../llm';
import { buildLlmContext } from './index';

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-pictures-for-'));
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

/** What the maker was given of each file, and in which order all happened. */
function world(sight: Sight) {
  const log: string[] = [];
  const maker = {
    picture: async (source: () => Promise<Uint8Array | null>) => {
      const bytes = await source();
      log.push(bytes === null ? 'too large' : `${bytes.length} bytes`);
      return { kind: 'failed', fault: 'no-picture' };
    },
  } as unknown as PictureMaker;
  const deps = {
    llmTasks: new LlmTaskRegistry(),
    readPoint: { route: () => ({ readsPrivate: false, check: () => undefined }) },
    pictures: { maker, modelName: () => 'm', sight: async () => (log.push('sight'), sight) },
  } as unknown as Parameters<typeof buildLlmContext>[0];
  return { log, llm: buildLlmContext(deps) };
}

describe('the files of a plugin that go to a model as pictures', () => {
  it('are read once the model is known to see, and only up to the size a picture may have', async () => {
    fs.mkdirSync(folder, { recursive: true });
    const [small, large] = [path.join(folder, 'a.png'), path.join(folder, 'b.png')];
    fs.writeFileSync(small, 'abc');
    fs.writeFileSync(large, '');
    fs.truncateSync(large, PICTURE_MAX_BYTES + 1);
    const { log, llm } = world({ kind: 'sees' });
    expect(await llm.picturesFor([small, large, path.join(folder, 'gone.png')])).toEqual([null, null, null]);
    expect([log[0], ...log.slice(1).sort()]).toEqual(['sight', '0 bytes', '3 bytes', 'too large']);
  });

  it('stay unread for one that does not', async () => {
    const { log, llm } = world({ kind: 'blind' });
    expect([await llm.picturesFor(['C:/a.png']), log]).toEqual([null, ['sight']]);
  });
});
