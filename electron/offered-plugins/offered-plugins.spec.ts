import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OfferedPluginsView } from '../../shared/ipc-api';
import { writePluginZip } from '../../test-support/plugin-zip';
import { PluginInstaller, type PluginInstallerDeps } from '../plugin-host';
import { KeptList } from './kept-list';
import { listSource } from './list-address';
import { Stopped, withoutSignIn } from './list-repository';
import { OfferedPlugins } from './offered-plugins';

vi.mock('electron', () => ({ dialog: {}, shell: {}, app: {}, BrowserWindow: { getAllWindows: () => [] } }));

let tmp = '';
const at = (...parts: string[]): string => path.join(tmp, ...parts);

function packed(id: string, version = '0.2.0'): Buffer {
  return fs.readFileSync(writePluginZip(at('made.zip'), { 'plugin.json': JSON.stringify({ id, name: id, version, apiVersion: 1, main: 'main.js' }), 'main.js': '' }));
}

function entryOf(id: string, archive: Buffer, over: Record<string, unknown> = {}): Record<string, unknown> {
  return { id, name: id, description: `About ${id}`, version: '0.2.0', requires: { sdk: '1.0' }, file: `packages/${id}.zip`, size: archive.length, sha256: createHash('sha256').update(archive).digest('hex'), ...over };
}

/** A repository without Git: what it serves can be changed between two calls. */
class Shelf {
  list: unknown = { format: 1, plugins: [] };
  archive: Buffer = Buffer.alloc(0);
  reachable = true;
  readonly asked: string[] = [];
  open = (): Promise<string> => (this.reachable ? Promise.resolve(typeof this.list === 'string' ? this.list : JSON.stringify(this.list)) : Promise.reject(new Error('Authentication failed')));
  package = (file: string): Promise<Buffer> => {
    this.asked.push(file);
    return Promise.resolve(this.archive);
  };
  clear = (): Promise<void> => Promise.resolve();
  stop = vi.fn();
}

let shelf: Shelf;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-offered-'));
  shelf = new Shelf();
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function offered(goesBefore: (id: string) => boolean = () => false): OfferedPlugins {
  const host = { pluginById: () => undefined, textRefusal: () => Promise.resolve(null) } as unknown as PluginInstallerDeps['pluginHost'];
  const installer = new PluginInstaller({ userRoot: at('plugins'), pluginHost: host, dreyVersion: '0.10.0', log: () => undefined });
  return new OfferedPlugins({ repository: shelf, kept: new KeptList(at('list.json')), installer, userRoot: at('plugins'), versions: { sdk: { major: 1, minor: 292 }, drey: '0.10.0' }, goesBefore, log: () => undefined });
}

const onDisk = (id: string, version: string): void => {
  fs.mkdirSync(at('plugins', id), { recursive: true });
  fs.writeFileSync(at('plugins', id, 'plugin.json'), JSON.stringify({ id, name: id, version, apiVersion: 1 }));
};
const short = ({ plugins }: OfferedPluginsView): unknown[] => plugins.map(({ id, act, installed }) => [id, act, installed?.version ?? null]);

describe('what is installed is what the list names', () => {
  it('installs the package of a listed plugin and says that it waits for a restart', async () => {
    shelf.archive = packed('pictures');
    shelf.list = { format: 1, plugins: [entryOf('pictures', shelf.archive)] };
    const plugins = offered();
    await plugins.look();
    await plugins.install('pictures');
    expect((await plugins.view()).plugins[0]).toMatchObject({ installed: { version: '0.2.0', offByDefault: false }, act: null, waits: true });
    expect(fs.existsSync(at('plugins', 'pictures', 'main.js'))).toBe(true);
  });

  const altered = (good: Buffer): Buffer => {
    const other = Buffer.from(good);
    other[40]! ^= 1;
    return other;
  };
  it.each([
    ['another content of the same size', altered, false],
    ['a shorter file', (good: Buffer) => good.subarray(1), false],
    ['a package of another plugin, though size and hash are right', () => packed('spy-tool'), true],
    ['a package of another version, though size and hash are right', () => packed('pictures', '9.0.0'), true],
  ])('refuses %s', async (_name, change, listed) => {
    const good = packed('pictures');
    shelf.archive = change(good);
    shelf.list = { format: 1, plugins: [entryOf('pictures', listed ? shelf.archive : good)] };
    const plugins = offered();
    await plugins.look();
    await plugins.install('pictures');
    expect(await plugins.view()).toMatchObject({ run: null, failed: { id: 'pictures', message: 'The package is not the one the list names. Nothing was installed.' } });
    expect(fs.existsSync(at('plugins'))).toBe(false);
  });

  it('takes only the id of a plugin that is offered', async () => {
    shelf.archive = packed('pictures');
    const entry = entryOf('pictures', shelf.archive);
    shelf.list = { format: 1, plugins: [entry, { ...entry, id: 'newer', requires: { sdk: '1.999' } }, { ...entry, id: 'current' }, { ...entry, id: 'shipped' }] };
    onDisk('current', '0.2.0');
    const plugins = offered((id) => id === 'shipped');
    await expect(plugins.install('pictures')).rejects.toThrow('not offered'); // no list yet
    await plugins.look();
    for (const id of ['unknown', '../pictures', 'packages/pictures.zip', 'newer', 'current', 'shipped']) {
      await expect(plugins.install(id), id).rejects.toThrow('not offered');
    }
    expect(shelf.asked).toEqual([]);
  });

  it('installs nothing after Cancel, also when Git has not begun', async () => {
    shelf.archive = packed('pictures');
    shelf.list = { format: 1, plugins: [entryOf('pictures', shelf.archive)] };
    const plugins = offered();
    await plugins.look();
    const look = plugins.look();
    const run = plugins.install('pictures');
    while ((await plugins.view()).run === null) {
      await Promise.resolve();
    }
    plugins.cancel();
    await Promise.all([look, run]);
    expect(await plugins.view()).toMatchObject({ run: null, failed: null });
    shelf.package = () => Promise.reject(new Stopped());
    await plugins.install('pictures');
    expect(await plugins.view()).toMatchObject({ run: null, failed: null });
    expect(fs.existsSync(at('plugins'))).toBe(false);
  });
});

describe('what is offered', () => {
  it.each([
    ['0.1.9', '0.2.0', 'update'],
    ['0.2.0', '0.10.0', 'update'],
    ['0.2.0-dev.3', '0.2.0', 'update'],
    ['0.2.0', '0.2.0', null],
    ['0.3.0', '0.2.0', null],
    ['0.2.0', '0.2.0-dev.3', null],
    ['my build', '0.2.0', null],
  ])('installed %s, on the list %s: %s', async (here, there, act) => {
    onDisk('pictures', here);
    shelf.list = { format: 1, plugins: [entryOf('pictures', Buffer.alloc(1), { version: there })] };
    const plugins = offered();
    await plugins.look();
    expect(short(await plugins.view())).toEqual([['pictures', act, here]]);
  });

  it('keeps only what is installed when the list cannot be reached or read, also after a restart', async () => {
    onDisk('larchitect', '0.1.0');
    const list = { format: 1, plugins: ['pictures', 'larchitect'].map((id) => entryOf(id, Buffer.alloc(1))) };
    shelf.list = list;
    const plugins = offered();
    await plugins.look();
    expect(short(await offered().view())).toEqual([['pictures', 'install', null], ['larchitect', 'update', '0.1.0']]);
    shelf.reachable = false;
    await plugins.look();
    expect(short(await plugins.view())).toEqual([['larchitect', null, '0.1.0']]);
    expect(short(await offered().view())).toEqual([['larchitect', null, '0.1.0']]);
    shelf.reachable = true;
    for (const broken of ['<html>', { format: 2 }]) {
      shelf.list = broken;
      await plugins.look();
      expect(short(await plugins.view())).toEqual([['larchitect', null, '0.1.0']]);
    }
  });
});

describe('the source', () => {
  it('is fixed in a packaged Drey, and a test can name only one on this computer', () => {
    const load = vi.fn(() => {
      throw new Error('asked');
    });
    expect(listSource(true, { DREY_E2E_PLUGIN_LIST: 'http://127.0.0.1:1/x.git' }, load)).toEqual({ address: 'https://github.com/lariscus/plugins.git', atStart: true });
    const inTest = (named: string): string | null => listSource(false, { DREY_E2E_PLUGIN_LIST: named }).address;
    expect(inTest('http://127.0.0.1:4001/plugins.git')).toBe('http://127.0.0.1:4001/plugins.git');
    for (const none of ['', 'https://elsewhere.example/plugins.git', 'http://127.0.0.1:1@elsewhere.example/plugins.git', '--upload-pack=x']) {
      expect(inTest(none), none).toBeNull();
    }
  });

  it('keeps a sign-in out of the log', () => {
    expect(withoutSignIn("fatal: unable to access 'https://me:secret@github.com/x.git/'")).toBe("fatal: unable to access 'https://github.com/x.git/'");
  });
});
