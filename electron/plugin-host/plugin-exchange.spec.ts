import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLUGIN_API_VERSION } from '../../shared/plugin-api';
import { writePluginZip } from '../../test-support/plugin-zip';
import { PluginInstaller } from './plugin-installer';
import { settleExchanges } from './plugin-exchange';

vi.mock('electron', () => ({ dialog: {}, shell: { trashItem: () => Promise.reject(new Error('no recycle bin')) }, BrowserWindow: { getAllWindows: () => [] } }));

/**
 * An upgrade replaces the plugin's folder, which also holds the person's settings. Whatever step fails or is cut
 * off by a crash, the settings are there after the next start, with one whole version of the plugin beside them.
 */
let userRoot = '';
let tmp = '';
let log: string[] = [];
const target = (): string => path.join(userRoot, 'packed');
const aside = (): string => path.join(userRoot, '.previous-packed');
const staging = (): string => path.join(userRoot, '.staging-packed');
const version = (folder = target()): string => (JSON.parse(fs.readFileSync(path.join(folder, 'plugin.json'), 'utf8')) as { version: string }).version;
const settings = (folder = target()): string => fs.readFileSync(path.join(folder, 'config.json'), 'utf8');

const installer = (): PluginInstaller =>
  new PluginInstaller({ userRoot, pluginHost: { pluginById: () => null, textRefusal: () => Promise.resolve(null) } as never, dreyVersion: '0.8.1', log: (message) => log.push(message) });
const install = (to: string, more: Record<string, string> = {}) => {
  const manifest = { id: 'packed', name: 'Packed', version: to, apiVersion: PLUGIN_API_VERSION.major, main: 'main.js' };
  const zip = writePluginZip(path.join(tmp, 'p.zip'), { 'plugin.json': JSON.stringify(manifest), 'main.js': to, ...more });
  return installer().install(zip);
};
const settle = (): Promise<void> => settleExchanges(userRoot, (message) => log.push(message));

const held = (): Error => Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });

/** Fails the renames that `fails` names, as a file another program holds does. */
function failRenames(fails: (from: string, to: string) => boolean, error = new Error('rename refused')): void {
  const rename = fs.promises.rename.bind(fs.promises);
  vi.spyOn(fs.promises, 'rename').mockImplementation((from, to) =>
    fails(String(from), String(to)) ? Promise.reject(error) : rename(from, to),
  );
}

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-plugin-exchange-'));
  userRoot = path.join(tmp, 'plugins');
  log = [];
  await install('1.0.0');
  fs.writeFileSync(path.join(target(), 'config.json'), '{"mine":1}');
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('an upgrade that fails', () => {
  it('while the old folder is removed: the settings stay', async () => {
    const rm = fs.promises.rm.bind(fs.promises);
    vi.spyOn(fs.promises, 'rm').mockImplementation(async (folder, options) => {
      if (![target(), aside()].includes(String(folder)) || !fs.existsSync(String(folder))) return rm(folder, options);
      // Half-way: the settings are gone already, another file is held.
      await rm(path.join(String(folder), 'config.json'), { force: true });
      throw new Error('held');
    });

    await install('2.0.0');

    expect(settings()).toBe('{"mine":1}');
    expect(version()).toBe('2.0.0');
    vi.restoreAllMocks();
    await settle();
    expect([version(), settings(), fs.existsSync(aside())]).toEqual(['2.0.0', '{"mine":1}', false]);
  });

  it('while the old folder is moved aside: nothing has changed, and nothing is left over', async () => {
    failRenames((from) => from === target());
    await expect(install('2.0.0')).resolves.toMatchObject({ status: 'error', reason: 'io' });
    expect([version(), settings(), fs.readdirSync(userRoot)]).toEqual(['1.0.0', '{"mine":1}', ['packed']]);
  });

  it('while the new folder takes its place: the old one is put back at once', async () => {
    failRenames((from) => from === staging());
    await expect(install('2.0.0')).resolves.toMatchObject({ status: 'error', reason: 'io' });
    expect([version(), settings(), fs.readdirSync(userRoot)]).toEqual(['1.0.0', '{"mine":1}', ['packed']]);
  });

  it('while the old folder is put back as well: the next start does it, with what the plugin saved since', async () => {
    failRenames((from) => from === staging() || from === aside());
    await expect(install('2.0.0')).resolves.toMatchObject({ status: 'error', reason: 'io' });
    expect([fs.existsSync(target()), settings(aside())]).toEqual([false, '{"mine":1}']);
    // The plugin of this session runs on and saves.
    fs.mkdirSync(target());
    fs.writeFileSync(path.join(target(), 'config.json'), '{"mine":2}');

    vi.restoreAllMocks();
    await settle();
    expect([version(), JSON.parse(settings()), fs.readdirSync(userRoot)]).toEqual(['1.0.0', { mine: 2 }, ['packed']]);
  });

  it.each([
    ['only one setting, because it had not read the others', '{"added":1}', { mine: 1, added: 1 }],
    ['half a file', '{"mine":', { mine: 1 }],
  ])('and the plugin saved %s: the fuller settings stay', async (_case, saved, kept) => {
    fs.renameSync(target(), aside());
    fs.mkdirSync(target());
    fs.writeFileSync(path.join(target(), 'config.json'), saved);
    await settle();
    expect([version(), JSON.parse(settings()), fs.readdirSync(userRoot)]).toEqual(['1.0.0', kept, ['packed']]);
  });

  it('while the settings are read: the old folder is not touched', async () => {
    vi.spyOn(fs.promises, 'copyFile').mockRejectedValue(new Error('unreadable'));
    await expect(install('2.0.0')).resolves.toMatchObject({ status: 'error', reason: 'io' });
    expect([version(), fs.readdirSync(userRoot)]).toEqual(['1.0.0', ['packed']]);
  });
});

describe('an upgrade while a program runs from the folder', () => {
  it('names the cause and changes nothing', async () => {
    failRenames((from) => from === target(), held());
    await expect(install('2.0.0')).resolves.toMatchObject({ status: 'error', message: 'Packed is in use: a program from its folder is still running. Stop it and try again.' });
    expect([version(), settings(), fs.readdirSync(userRoot)]).toEqual(['1.0.0', '{"mine":1}', ['packed']]);
  });
});

describe('what an upgrade carries over', () => {
  const put = (name: string, text: string): void => {
    fs.mkdirSync(path.dirname(path.join(target(), name)), { recursive: true });
    fs.writeFileSync(path.join(target(), name), text);
  };
  const read = (name: string): string | null => (fs.existsSync(path.join(target(), name)) ? fs.readFileSync(path.join(target(), name), 'utf8') : null);

  it('every file the plugin wrote, and none of the old package', async () => {
    await install('1.1.0', { 'old/part.js': 'old', 'strings.en.json': '{}' });
    put('turn-manifests/vault/a.jsonl', 'kept');
    put('old/part.js', 'changed by hand');
    await expect(install('2.0.0')).resolves.toMatchObject({ status: 'installed', upgraded: true });
    expect([read('turn-manifests/vault/a.jsonl'), read('old/part.js'), read('strings.en.json'), read('main.js')]).toEqual(['kept', null, null, '2.0.0']);
    await install('3.0.0');
    expect(read('turn-manifests/vault/a.jsonl')).toBe('kept');
  });

  it('everything but the old texts when an older Drey installed the package and left no list of its files', async () => {
    fs.rmSync(path.join(target(), '.package-files.json'), { force: true });
    put('data/a.txt', 'kept');
    put('strings.en.json', '{}');
    await install('2.0.0');
    expect([read('data/a.txt'), read('strings.en.json'), read('main.js')]).toEqual(['kept', null, '2.0.0']);
  });

  it('the settings as they are when the old folder goes, not as they were when the install began', async () => {
    const rename = fs.promises.rename.bind(fs.promises);
    vi.spyOn(fs.promises, 'rename').mockImplementation((from, to) => {
      if (String(from) === target()) {
        put('config.json', '{"mine":3}');
        put('data/late.txt', 'late');
      }
      return rename(from, to);
    });
    await install('2.0.0');
    expect([version(), settings(), read('data/late.txt')]).toEqual(['2.0.0', '{"mine":3}', 'late']);
  });

  it('the settings of the person, not the ones in the package', async () => {
    await install('2.0.0', { 'config.json': '{"packed":true}' });
    expect(settings()).toBe('{"mine":1}');
  });
});

describe('Remove', () => {
  it('takes what an upgrade left over as well, so the plugin does not come back', async () => {
    fs.cpSync(target(), staging(), { recursive: true });
    fs.cpSync(target(), aside(), { recursive: true });
    await expect(installer().uninstall('packed')).resolves.toMatchObject({ status: 'removed' });
    await settle();
    expect(fs.readdirSync(userRoot)).toEqual([]);
  });

  it('fails as a whole while a leftover is held', async () => {
    fs.cpSync(target(), aside(), { recursive: true });
    const rm = fs.promises.rm.bind(fs.promises);
    vi.spyOn(fs.promises, 'rm').mockImplementation((folder, options) => (String(folder) === aside() ? Promise.reject(held()) : rm(folder, options)));
    await expect(installer().uninstall('packed')).resolves.toMatchObject({ status: 'error', reason: 'io' });
    expect([version(), settings()]).toEqual(['1.0.0', '{"mine":1}']);
  });

  it('fails as a whole while a program runs from the folder, and names the cause', async () => {
    failRenames((from) => from === target(), held());
    const rm = fs.promises.rm.bind(fs.promises);
    vi.spyOn(fs.promises, 'rm').mockImplementation(async (folder, options) => {
      if (String(folder) !== target()) return rm(folder, options);
      await rm(path.join(target(), 'config.json'), { force: true });
      throw held();
    });
    await expect(installer().uninstall('packed')).resolves.toMatchObject({ status: 'error', message: 'packed is in use: a program from its folder is still running. Stop it and try again.' });
    expect([version(), settings()]).toEqual(['1.0.0', '{"mine":1}']);
  });
});

describe('an upgrade that a crash cut off', () => {
  /** A complete new folder, as it stands before the exchange. */
  const staged = (): void => {
    fs.cpSync(target(), staging(), { recursive: true });
    fs.writeFileSync(path.join(staging(), 'plugin.json'), '{"version":"2.0.0"}');
  };

  it('before the exchange: the old version stays, the staging folder goes', async () => {
    staged();
    await settle();
    expect([version(), settings(), fs.readdirSync(userRoot)]).toEqual(['1.0.0', '{"mine":1}', ['packed']]);
  });

  it('between the two renames: it is undone', async () => {
    staged();
    fs.renameSync(target(), aside());
    await settle();
    expect([version(), settings(), fs.readdirSync(userRoot)]).toEqual(['1.0.0', '{"mine":1}', ['packed']]);
  });

  it('before the old folder was removed: it is finished', async () => {
    staged();
    fs.renameSync(target(), aside());
    fs.renameSync(staging(), target());
    await settle();
    expect([version(), settings(), fs.readdirSync(userRoot)]).toEqual(['2.0.0', '{"mine":1}', ['packed']]);
  });

  it('with only the staging folder left: the settings in it are kept, by the next start and by the next install', async () => {
    staged();
    fs.rmSync(target(), { recursive: true });
    await install('3.0.0');
    expect([version(), settings()]).toEqual(['3.0.0', '{"mine":1}']);

    staged();
    fs.rmSync(target(), { recursive: true });
    await settle();
    expect([version(), settings(), fs.readdirSync(userRoot)]).toEqual(['2.0.0', '{"mine":1}', ['packed']]);
  });

  it('in the middle of a first install: the half-written folder goes', async () => {
    fs.rmSync(target(), { recursive: true });
    fs.mkdirSync(staging());
    fs.writeFileSync(path.join(staging(), 'plugin.json'), '{}');
    fs.writeFileSync(path.join(staging(), 'config.json'), '{}'); // the package brings one, which says nothing about the rest
    await settle();
    expect(fs.readdirSync(userRoot)).toEqual([]);
  });

  it('a plugin that cannot be settled holds up neither the start nor the others, and is logged', async () => {
    for (const id of ['aa', 'packed']) fs.mkdirSync(path.join(userRoot, '.previous-' + id), { recursive: true });
    fs.rmSync(target(), { recursive: true });
    fs.writeFileSync(path.join(aside(), 'config.json'), '{"mine":1}');
    failRenames((from) => from.endsWith('.previous-aa'));
    await settle();
    expect(settings()).toBe('{"mine":1}');
    expect(log.join('\n')).toContain('plugin "aa": an interrupted install could not be settled');
  });
});
