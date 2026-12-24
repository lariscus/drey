import { promises as fsp } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConfigUnreadableError } from './config-unreadable-error';
import { FileConfigStore } from './file-config';

/** D-351: an engine config that exists but does not read is never {}; temp files only, never the owner's config. */
let root: string;
let file: string;
const TORN = '{"engine.token": "keep-me", "workspaces.registered": [';

beforeEach(async () => {
  root = await fsp.mkdtemp(path.join(tmpdir(), 'file-config-unreadable-'));
  file = path.join(root, 'config.json');
});

afterEach(async () => {
  await fsp.rm(root, { recursive: true, force: true });
});

describe('FileConfigStore over an unreadable file (D-351)', () => {
  it('rejects a read instead of answering from an empty config', async () => {
    await fsp.writeFile(file, TORN, 'utf8');
    const store = new FileConfigStore(file, []);
    const error = await store.get('workspaces.registered').then(() => null, (e: unknown) => e);
    expect(ConfigUnreadableError.is(error)).toBe(true);
    expect(String((error as Error).message)).toContain(file);
  });

  it('never overwrites the file: set, setMany, delete and dropStoredSecrets all reject', async () => {
    await fsp.writeFile(file, TORN, 'utf8');
    const store = new FileConfigStore(file, []);
    await expect(store.set('engine.token', 'fresh')).rejects.toThrow(ConfigUnreadableError);
    await expect(store.setMany([['workspaces.registered', []]])).rejects.toThrow(ConfigUnreadableError);
    await expect(store.delete('engine.token')).rejects.toThrow(ConfigUnreadableError);
    await expect(store.dropStoredSecrets()).rejects.toThrow(ConfigUnreadableError);
    expect(await fsp.readFile(file, 'utf8')).toBe(TORN);
  });

  it('keeps one byte copy beside the file, and never deletes it', async () => {
    await fsp.writeFile(file, TORN, 'utf8');
    const store = new FileConfigStore(file, []);
    await store.get('x').catch(() => undefined);
    await store.get('x').catch(() => undefined);
    const copies = (await fsp.readdir(root)).filter((name) => name.startsWith('config.json.unreadable-'));
    expect(copies).toHaveLength(1);
    expect(await fsp.readFile(path.join(root, copies[0]!), 'utf8')).toBe(TORN);
  });

  it('reads JSON that is not an object as unreadable too', async () => {
    await fsp.writeFile(file, 'null', 'utf8');
    await expect(new FileConfigStore(file, []).get('x')).rejects.toThrow(ConfigUnreadableError);
  });

  it('reads the file again once it is repaired', async () => {
    await fsp.writeFile(file, TORN, 'utf8');
    const store = new FileConfigStore(file, []);
    await expect(store.get('engine.token')).rejects.toThrow(ConfigUnreadableError);
    await fsp.writeFile(file, '{"engine.token":"keep-me"}', 'utf8');
    expect(await store.get('engine.token')).toBe('keep-me');
  });

  it('still takes a missing file for an empty config (a first start)', async () => {
    expect(await new FileConfigStore(file, []).get('engine.token')).toBeUndefined();
  });
});

describe('FileConfigStore and a file another program holds for a moment (D-351)', () => {
  const held = (code: string): NodeJS.ErrnoException => Object.assign(new Error(`${code}: held`), { code });

  it('a read refused as busy, denied or locked is tried again and then answers', async () => {
    for (const code of ['EBUSY', 'EPERM', 'EACCES']) {
      let refusals = 2;
      const readFile = async (f: string): Promise<Buffer> => (refusals-- > 0 ? Promise.reject(held(code)) : fsp.readFile(f));
      await fsp.writeFile(file, '{"a": 1}', 'utf8');
      expect(await new FileConfigStore(file, [], { readFile, retryDelaysMs: [0, 0] }).get('a')).toBe(1);
    }
  });

  it('a read still held after the retries is unreadable, as another error is at once', async () => {
    let reads = 0;
    const always = (error: NodeJS.ErrnoException) => async (): Promise<Buffer> => {
      reads += 1;
      return Promise.reject(error);
    };
    const busy = await new FileConfigStore(file, [], { readFile: always(held('EBUSY')), retryDelaysMs: [0, 0] }).get('a').then(() => null, (e: unknown) => e);
    expect(ConfigUnreadableError.is(busy)).toBe(true);
    expect(reads).toBe(3);
    reads = 0;
    const other = await new FileConfigStore(file, [], { readFile: always(held('EISDIR')), retryDelaysMs: [0, 0] }).get('a').then(() => null, (e: unknown) => e);
    expect(ConfigUnreadableError.is(other)).toBe(true);
    expect(reads).toBe(1);
  });

  it('the copy holds the bytes that were read, also when the file changed since', async () => {
    await fsp.writeFile(file, '{"repaired": true}', 'utf8');
    const store = new FileConfigStore(file, [], { readFile: async () => Buffer.from(TORN, 'utf8') });
    const error = await store.get('a').then(() => null, (e: unknown) => e);
    const copy = (error as ConfigUnreadableError).copy;
    expect(copy).not.toBeNull();
    expect(await fsp.readFile(copy!, 'utf8')).toBe(TORN);
  });
});
