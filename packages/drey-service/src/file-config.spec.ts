import { promises as fsp } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SecretSetting } from '../../../shared/plugin-api/service-part';
import { secretsOf } from './config-secrets';
import { PartSettings } from './part-settings';
import { FileConfigStore } from './file-config';

const SECRETS: readonly SecretSetting[] = [{ key: 'chat.apiKey' }, { key: 'chat.webSearch', field: 'apiKey' }];

let root: string;
let file: string;

beforeEach(async () => {
  root = await fsp.mkdtemp(path.join(tmpdir(), 'file-config-'));
  file = path.join(root, 'home', 'config.json');
});

afterEach(async () => {
  await fsp.rm(root, { recursive: true, force: true });
});

const onDisk = async (): Promise<Record<string, unknown>> => JSON.parse(await fsp.readFile(file, 'utf8')) as Record<string, unknown>;

describe('FileConfigStore.setMany', () => {
  it('writes every key and keeps the ones it was not given (the engine token, paired devices)', async () => {
    await new FileConfigStore(file, SECRETS).set('engine.token', 'keep-me');
    await new FileConfigStore(file, SECRETS).setMany([['backend', 'dricket'], ['dk.store', 'E:/new']]);
    expect(await onDisk()).toEqual({ 'engine.token': 'keep-me', backend: 'dricket', 'dk.store': 'E:/new' });
  });

  it('replaces an old value, and a later store over the same file reads the new one', async () => {
    await new FileConfigStore(file, SECRETS).setMany([['dk.store', 'E:/old']]);
    await new FileConfigStore(file, SECRETS).setMany([['dk.store', 'E:/new']]);
    expect(await new FileConfigStore(file, SECRETS).get('dk.store')).toBe('E:/new');
  });

  it('creates the engine home when it does not exist yet (a first start)', async () => {
    await new FileConfigStore(file, SECRETS).setMany([['backend', 'shadow']]);
    expect((await onDisk())['backend']).toBe('shadow');
  });
});

describe('FileConfigStore writes (D-89)', () => {
  it('overlapping sets all land — each write has its own temp file and they run one at a time', async () => {
    const store = new FileConfigStore(file, SECRETS);
    await Promise.all(Array.from({ length: 40 }, (_, i) => store.set(`k${i}`, i)));
    const disk = await onDisk();
    expect(Object.keys(disk)).toHaveLength(40);
    expect(await fsp.readdir(path.dirname(file))).toEqual(['config.json']);
  });

  it('two stores over one file never collide on a temp name', async () => {
    const one = new FileConfigStore(file, SECRETS);
    const two = new FileConfigStore(file, SECRETS);
    await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? one : two).set(`k${i}`, i)));
    expect(await fsp.readdir(path.dirname(file))).toEqual(['config.json']);
  });
});

const KEY = 'test-key-123';
const WEB_KEY = 'test-web-key-456';
const WEB = { enabled: true, provider: 'brave', apiKey: WEB_KEY, baseUrl: '', approval: 'ask' };

describe('FileConfigStore keeps the connection keys in memory only (D-248)', () => {
  it('set and setMany: the reader gets the keys, the file never holds them, the other settings are written', async () => {
    const store = new FileConfigStore(file, SECRETS);
    expect(store.secretsReceived()).toBe(false);
    await store.set('chat.apiKey', KEY);
    await store.setMany([
      ['chat.webSearch', WEB],
      ['chat.model', 'm'],
    ]);
    expect(store.secretsReceived()).toBe(true);
    expect([store.secretReceived('chat.apiKey'), store.secretReceived('part.one.chat.apiKey')]).toEqual([true, false]);
    await expect(store.get('chat.apiKey')).resolves.toBe(KEY);
    await expect(store.get('chat.webSearch')).resolves.toEqual(WEB);
    const text = await fsp.readFile(file, 'utf8');
    expect(text).not.toContain(KEY);
    expect(text).not.toContain(WEB_KEY);
    expect(JSON.parse(text)).toEqual({ 'chat.webSearch': { enabled: true, provider: 'brave', baseUrl: '', approval: 'ask' }, 'chat.model': 'm' });
  });

  it("the key a part names stays out of the file under the part's prefix too", async () => {
    const store = new FileConfigStore(file, secretsOf([{ id: 'notes', secrets: [{ key: 'model.key' }, { key: 'search', field: 'token' }] }]));
    const settings = new PartSettings(store, { id: 'notes', secrets: [{ key: 'model.key' }] });
    await settings.setMany([['model.key', KEY], ['search', { token: WEB_KEY, url: 'u' }]]);
    expect(await onDisk()).toEqual({ 'part.notes.search': { url: 'u' } });
    expect(await settings.get('model.key')).toBe(KEY);
    expect(settings.secretsReceived()).toBe(true);
  });

  it('a cleared key pushed by Drey counts as received (a connection without a key)', async () => {
    const store = new FileConfigStore(file, SECRETS);
    await store.set('chat.apiKey', null);
    expect(store.secretsReceived()).toBe(true);
    expect('chat.apiKey' in (await onDisk())).toBe(false);
  });

  it('an older version\'s file: the start removes the keys, keeps every other setting, and does not use the old key', async () => {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const old = { 'engine.token': 'tok', 'dk.store': 'E:/s', 'chat.apiKey': KEY, 'chat.webSearch': WEB, 'remote.devices': [{ id: 'd', tokenHash: 'h' }] };
    await fsp.writeFile(file, JSON.stringify(old), 'utf8');
    const store = new FileConfigStore(file, SECRETS);
    await expect(store.dropStoredSecrets()).resolves.toBe(true);
    const text = await fsp.readFile(file, 'utf8');
    expect(text).not.toContain(KEY);
    expect(text).not.toContain(WEB_KEY);
    expect(JSON.parse(text)).toEqual({ ...old, 'chat.apiKey': undefined, 'chat.webSearch': { enabled: true, provider: 'brave', baseUrl: '', approval: 'ask' } });
    await expect(store.get('chat.apiKey')).resolves.toBeUndefined();
    expect(store.secretsReceived()).toBe(false);
    await expect(store.dropStoredSecrets()).resolves.toBe(false);
    await expect(new FileConfigStore(file, SECRETS).dropStoredSecrets()).resolves.toBe(false);
    expect(await fsp.readdir(path.dirname(file))).toEqual(['config.json']);
  });

  it('a file without a key is not written at the start', async () => {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, '{"dk.store":"E:/s"}', 'utf8');
    await expect(new FileConfigStore(file, SECRETS).dropStoredSecrets()).resolves.toBe(false);
    await expect(fsp.readFile(file, 'utf8')).resolves.toBe('{"dk.store":"E:/s"}');
  });

  it.skipIf(process.platform === 'win32')('writes the file for its owner alone (0600) where the OS has modes', async () => {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, '{}', { mode: 0o644 });
    await new FileConfigStore(file, SECRETS, { platform: 'linux' }).set('dk.store', 'E:/s');
    expect((await fsp.stat(file)).mode & 0o777).toBe(0o600);
  });
});

describe('the start\'s clean-up of an older version\'s leftovers (D-248)', () => {
  it('a cleared key is no key: nothing is removed or rewritten', async () => {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const text = '{"chat.apiKey":null,"chat.webSearch":{"provider":"brave","apiKey":""}}';
    await fsp.writeFile(file, text, 'utf8');
    await expect(new FileConfigStore(file, SECRETS).dropStoredSecrets()).resolves.toBe(false);
    await expect(fsp.readFile(file, 'utf8')).resolves.toBe(text);
  });

  it('removes only the temp files of a crashed write of this file, which may hold a key', async () => {
    const dir = path.dirname(file);
    await fsp.mkdir(dir, { recursive: true });
    const names = ['.config.json.0a1b2c3d.tmp', '.config.json.zzzz.tmp', '.other.json.0a1b2c3d.tmp', 'config.json.0a1b2c3d.tmp', '.config.json.0a1b2c3d.tmp.bak'];
    for (const name of names) {
      await fsp.writeFile(path.join(dir, name), `{"chat.apiKey":"${KEY}"}`, 'utf8');
    }
    await expect(new FileConfigStore(file, SECRETS).removeLeftoverTemps()).resolves.toBe(1);
    expect((await fsp.readdir(dir)).sort()).toEqual(names.slice(1).sort());
  });

  it('removes the single `config.json.tmp` of a version before D-89 too, and no look-alike', async () => {
    const dir = path.dirname(file);
    await fsp.mkdir(dir, { recursive: true });
    const names = ['config.json.tmp', 'other.json.tmp', 'config.json.tmp.bak', 'xconfig.json.tmp', '.config.json.tmp'];
    for (const name of names) {
      await fsp.writeFile(path.join(dir, name), `{"chat.apiKey":"${KEY}"}`, 'utf8');
    }
    await expect(new FileConfigStore(file, SECRETS).removeLeftoverTemps()).resolves.toBe(1);
    expect((await fsp.readdir(dir)).sort()).toEqual(names.slice(1).sort());
  });
});
