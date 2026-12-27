import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLUGIN_API_VERSION } from '../../shared/plugin-api';
import { writePluginZip } from '../../test-support/plugin-zip';
import { PluginInstaller } from './plugin-installer';
import { readPluginCatalog, TextAreas } from './plugin-catalog';

vi.mock('electron', () => ({
  dialog: { showOpenDialog: () => Promise.resolve({ canceled: false, filePaths: [picked] }) },
  shell: { trashItem: () => Promise.reject(new Error('no recycle bin')) },
  BrowserWindow: { getAllWindows: () => [] },
}));

let tmp = '';
let picked = '';
let userRoot = '';
let log: string[] = [];

const MANIFEST = {
  id: 'packed',
  name: 'Packed plugin',
  version: '1.0.0',
  apiVersion: PLUGIN_API_VERSION.major,
  description: 'Written by plugin-installer.spec.ts',
  main: 'main/index.js',
  renderer: 'renderer/index.js',
};

const writeZip = (files: Record<string, string | Buffer>): string => writePluginZip(path.join(tmp, 'plugin-package.zip'), files);

function installer(discovered: { builtin: boolean; rootDir: string } | null = null): PluginInstaller {
  return new PluginInstaller({
    userRoot,
    pluginHost: { pluginById: () => discovered, textRefusal: () => Promise.resolve(null) } as never,
    dreyVersion: '0.8.1',
    log: (message) => log.push(message),
  });
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-plugin-install-'));
  userRoot = path.join(tmp, 'plugins');
  log = [];
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('PluginInstaller for the window', () => {
  it('installs only the package the user picked, once for each pick', async () => {
    const [mine, other] = ['mine.zip', 'other.zip'].map((name) => writePluginZip(path.join(tmp, name), { 'plugin.json': JSON.stringify(MANIFEST), 'main/index.js': '', 'renderer/index.js': '' }));
    const one = installer();
    await expect(one.installPicked(mine!)).rejects.toThrow('did not pick');
    picked = mine!;
    expect(await one.pickArchive()).toBe(mine);
    await expect(one.installPicked(other!)).rejects.toThrow('did not pick');
    await expect(one.installPicked(mine!)).resolves.toMatchObject({ status: 'installed' });
    await expect(one.installPicked(mine!)).rejects.toThrow('did not pick');
  });
});

describe('PluginInstaller.install', () => {
  it('makes one change at a time, whoever asks for it', async () => {
    const files = { 'plugin.json': JSON.stringify(MANIFEST), 'main/index.js': '', 'renderer/index.js': '' };
    const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`renderer/${i}.js`, 'x']));
    const [first, second] = [writePluginZip(path.join(tmp, 'a.zip'), { ...files, ...many }), writePluginZip(path.join(tmp, 'b.zip'), { ...files, 'main/new.js': '' })];
    const one = installer();
    const answers = await Promise.all([one.install(first), one.install(second), one.install(first), one.install(second)]);
    expect(answers.map(({ status }) => status)).toEqual(Array(4).fill('installed'));
    const [again, removed] = await Promise.all([one.put((await one.read(first)) as never), one.uninstall('packed')]);
    expect([again.status, removed.status, fs.existsSync(path.join(userRoot, 'packed'))]).toEqual(['installed', 'removed', false]);
  });

  it('installs a package and strips Node module-type markers next to the code', async () => {
    const zipPath = writeZip({
      'plugin.json': JSON.stringify(MANIFEST),
      'main/index.js': 'module.exports = { activate() {} };',
      'renderer/index.js': 'const mod = { activate() {} }; export default mod;',
      'package.json': '{"type":"module"}',
      'main/package.json': '{"type":"commonjs"}',
      // Compress-Archive writes backslash entry names; same marker, dropped too.
      'main\\package.json': '{"type":"module"}',
    });

    const result = await installer().install(zipPath);

    expect(result).toMatchObject({ status: 'installed', pluginId: 'packed', upgraded: false });
    const target = path.join(userRoot, 'packed');
    expect(fs.readFileSync(path.join(target, 'plugin.json'), 'utf8')).toContain('"packed"');
    expect(fs.existsSync(path.join(target, 'package.json'))).toBe(false);
    expect(fs.existsSync(path.join(target, 'main', 'package.json'))).toBe(false);
    // The payload itself is all there.
    expect(fs.existsSync(path.join(target, 'main', 'index.js'))).toBe(true);
    expect(fs.existsSync(path.join(target, 'renderer', 'index.js'))).toBe(true);
    expect(log.join('\n')).toContain('"packed" v1.0.0 installed');
  });

  it('gives a program of the package its execute bit where the system has one, and no other file', async () => {
    const files = { 'plugin.json': JSON.stringify(MANIFEST), 'main/index.js': '', 'renderer/index.js': '', 'dk/dk': '\x7fELF', 'tools/run.sh': '#!/bin/sh\n' };
    const zipPath = writePluginZip(path.join(tmp, 'programs.zip'), files, ['dk/dk', 'tools/run.sh']);
    const written = vi.spyOn(fs.promises, 'writeFile');

    await expect(installer().install(zipPath)).resolves.toMatchObject({ status: 'installed' });

    const modes = written.mock.calls.filter(([file]) => String(file).includes('.staging-packed')).map(([file, , options]) => [path.basename(String(file)), (options as { mode?: number } | undefined)?.mode]);
    written.mockRestore();
    expect(Object.fromEntries(modes)).toMatchObject({ dk: 0o755, 'run.sh': 0o755, 'index.js': 0o644, 'plugin.json': 0o644 });
    // The file system's own answer: Windows has no such bit.
    const canStart = (file: string): boolean => (fs.statSync(path.join(userRoot, 'packed', file)).mode & 0o100) !== 0;
    expect([canStart('dk/dk'), canStart('plugin.json')]).toEqual([process.platform !== 'win32', false]);
  });

  it('preserves and loads the catalog of a ZIP-installed plugin', async () => {
    const messages = { 'packed.count': '{n, plural, one {# file} other {# files}}' };
    const zip = writeZip({
      'plugin.json': JSON.stringify(MANIFEST),
      'main/index.js': 'module.exports = { activate() {} };',
      'renderer/index.js': 'export default { activate() {} };',
      'strings.en.json': JSON.stringify(messages),
    });
    await expect(installer().install(zip)).resolves.toMatchObject({ status: 'installed' });
    await expect(readPluginCatalog(path.join(userRoot, 'packed'), MANIFEST, new TextAreas([[MANIFEST]]))).resolves.toEqual(messages);
  });

  it('leaves a deeper package.json (bundled third-party content) untouched', async () => {
    const zipPath = writeZip({
      'plugin.json': JSON.stringify(MANIFEST),
      'main/index.js': 'module.exports = { activate() {} };',
      'renderer/index.js': 'const mod = { activate() {} }; export default mod;',
      'vendor/webapp/package.json': '{"type":"module"}',
    });

    const result = await installer().install(zipPath);

    expect(result).toMatchObject({ status: 'installed' });
    expect(
      fs.readFileSync(path.join(userRoot, 'packed', 'vendor', 'webapp', 'package.json'), 'utf8'),
    ).toBe('{"type":"module"}');
  });

  it('an upgrade keeps the settings and the copies of damaged ones', async () => {
    const files = { 'plugin.json': JSON.stringify(MANIFEST), 'main/index.js': '', 'renderer/index.js': '' };
    await installer().install(writeZip(files));
    const target = path.join(userRoot, 'packed');
    fs.writeFileSync(path.join(target, 'config.json'), '{"a":1}');
    fs.writeFileSync(path.join(target, 'config.json.corrupt-20261222-100000'), '{"b":');

    await expect(installer().install(writeZip(files))).resolves.toMatchObject({ status: 'installed', upgraded: true });

    expect(fs.readFileSync(path.join(target, 'config.json'), 'utf8')).toBe('{"a":1}');
    expect(fs.readFileSync(path.join(target, 'config.json.corrupt-20261222-100000'), 'utf8')).toBe('{"b":');
  });

  it('an upgrade stops before it replaces the folder when the settings cannot be read', async () => {
    const files = { 'plugin.json': JSON.stringify(MANIFEST), 'main/index.js': '', 'renderer/index.js': '' };
    await installer().install(writeZip(files));
    const settings = path.join(userRoot, 'packed', 'config.json');
    fs.writeFileSync(settings, '{"a":1}');
    const copy = vi.spyOn(fs.promises, 'copyFile').mockRejectedValue(new Error('unreadable'));

    await expect(installer().install(writeZip(files))).resolves.toMatchObject({ status: 'error', reason: 'io' });
    copy.mockRestore();
    expect(fs.readFileSync(settings, 'utf8')).toBe('{"a":1}');
  });

  it('refuses a plugin that needs a newer SDK or a newer Drey, naming both versions, and keeps the installed one', async () => {
    const { apiVersion, ...rest } = MANIFEST;
    const packageOf = (requires: Record<string, string>): string =>
      writeZip({ 'plugin.json': JSON.stringify({ ...rest, version: '2.0.0', requires }), 'main/index.js': '', 'renderer/index.js': '' });
    await installer().install(writeZip({ 'plugin.json': JSON.stringify(MANIFEST), 'main/index.js': '', 'renderer/index.js': '' }));

    const newer = `${apiVersion}.${PLUGIN_API_VERSION.minor + 1}`;
    await expect(installer().install(packageOf({ sdk: newer }))).resolves.toEqual({
      status: 'error',
      reason: 'api-version',
      message: `Packed plugin needs plugin SDK ${newer}. This Drey has ${PLUGIN_API_VERSION.major}.${PLUGIN_API_VERSION.minor}.`,
    });
    await expect(installer().install(packageOf({ sdk: `${apiVersion}.0`, drey: '0.9' }))).resolves.toEqual({
      status: 'error',
      reason: 'api-version',
      message: 'Packed plugin needs Drey 0.9. This is Drey 0.8.1.',
    });
    expect(fs.readFileSync(path.join(userRoot, 'packed', 'plugin.json'), 'utf8')).toContain('"1.0.0"');
  });

  it('accepts an old manifest that still lists permissions, whatever they say', async () => {
    const files = { 'plugin.json': JSON.stringify({ ...MANIFEST, permissions: ['documents', 'root'] }), 'main/index.js': '', 'renderer/index.js': '' };
    await expect(installer().install(writeZip(files))).resolves.toMatchObject({ status: 'installed' });
  });

  it('a first install keeps everything a shipped plugin of that id left in its folder', async () => {
    const target = path.join(userRoot, 'packed');
    fs.mkdirSync(path.join(target, 'seen'), { recursive: true });
    fs.writeFileSync(path.join(target, 'config.json'), '{"a":1}');
    fs.writeFileSync(path.join(target, 'seen', 'note.json'), '[]');

    const files = { 'plugin.json': JSON.stringify(MANIFEST), 'main/index.js': '', 'renderer/index.js': '' };
    await expect(installer().install(writeZip(files))).resolves.toMatchObject({ status: 'installed', upgraded: false });

    expect(fs.readFileSync(path.join(target, 'config.json'), 'utf8')).toBe('{"a":1}');
    expect(fs.readFileSync(path.join(target, 'seen', 'note.json'), 'utf8')).toBe('[]');
  });

  it('refuses the id of a built-in plugin', async () => {
    const files = { 'plugin.json': JSON.stringify(MANIFEST), 'main/index.js': '', 'renderer/index.js': '' };
    await expect(installer({ builtin: true, rootDir: 'x' }).install(writeZip(files))).resolves.toMatchObject({ status: 'error', reason: 'builtin-collision' });
    expect(fs.existsSync(path.join(userRoot, 'packed'))).toBe(false);
  });
});

describe('PluginInstaller.uninstall', () => {
  it('leaves a folder alone that holds only settings, such as that of a development plugin', async () => {
    const target = path.join(userRoot, 'packed');
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, 'config.json'), '{"a":1}');

    await expect(installer({ builtin: false, rootDir: 'elsewhere' }).uninstall('packed')).resolves.toMatchObject({ status: 'error', reason: 'not-found' });
    expect(fs.readFileSync(path.join(target, 'config.json'), 'utf8')).toBe('{"a":1}');
  });
});
