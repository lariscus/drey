import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLUGIN_API_VERSION } from '../../shared/plugin-api';
import { discoverPlugins, isSafeEntryPath, type DiscoveredPlugin } from './plugin-discovery';

let tmp = '';
let builtinRoot = '';
let userRoot = '';
let extraRoot = '';
let log: string[] = [];
let skipped: string[] = [];

/** Writes `<root>/<folder>/plugin.json`; a string is written as it is. */
function plugin(root: string, folder: string, manifest: Record<string, unknown> | string = {}): void {
  const dir = path.join(root, folder);
  fs.mkdirSync(dir, { recursive: true });
  const content =
    typeof manifest === 'string'
      ? manifest
      : JSON.stringify({
          id: folder,
          name: `Plugin ${folder}`,
          version: '1.0.0',
          apiVersion: PLUGIN_API_VERSION.major,
          ...manifest,
        });
  fs.writeFileSync(path.join(dir, 'plugin.json'), content);
}

function discover(disabled: string[] = [], extra: string | null = extraRoot, enabled: string[] = []): Promise<DiscoveredPlugin[]> {
  return discoverPlugins({
    builtinRoot,
    userRoot,
    extraRoot: extra,
    pluginsConfig: { disabled, enabled },
    dreyVersion: '0.8.1',
    log: (message) => log.push(message),
    onSkipped: (folder) => skipped.push(folder),
  });
}

const summary = (plugins: DiscoveredPlugin[]): string[] =>
  plugins.map((p) => `${p.manifest.id}:${p.status}:${p.builtin ? 'builtin' : 'user'}`);

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-plugins-'));
  builtinRoot = path.join(tmp, 'builtin');
  userRoot = path.join(tmp, 'user');
  extraRoot = path.join(tmp, 'extra');
  log = [];
  skipped = [];
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('isSafeEntryPath', () => {
  it('accepts relative paths inside the plugin folder', () => {
    for (const ok of ['main/index.js', 'renderer/index.js', 'a.css', 'renderer\\style.css']) {
      expect(isSafeEntryPath(ok)).toBe(true);
    }
  });

  it('refuses everything that could leave it', () => {
    for (const bad of ['', '/etc/passwd', '\\\\server\\share\\x.js', 'C:\\x.js', 'c:/x.js', '../x.js', 'a/../../x.js', './x.js', 'a//b.js', 'a/']) {
      expect(isSafeEntryPath(bad)).toBe(false);
    }
  });
});

describe('discoverPlugins', () => {
  it('finds nothing, and complains about nothing, when no root exists', async () => {
    await expect(discover()).resolves.toEqual([]);
    expect(log).toEqual([]);
  });

  it('finds plugins in every root, built-ins first, each root in name order', async () => {
    plugin(builtinRoot, 'tasks', { main: 'main/index.js', renderer: 'renderer/index.js', css: ['renderer/style.css'] });
    plugin(builtinRoot, 'assistant');
    plugin(userRoot, 'mine');
    plugin(extraRoot, 'fixture');
    fs.mkdirSync(path.join(userRoot, 'not-a-plugin'));
    fs.writeFileSync(path.join(userRoot, 'stray-file.txt'), '');

    const found = await discover();

    expect(summary(found)).toEqual([
      'assistant:active:builtin',
      'tasks:active:builtin',
      'mine:active:user',
      'fixture:active:user',
    ]);
    expect(found[1].rootDir).toBe(path.join(builtinRoot, 'tasks'));
    expect(found[1].manifest.main).toBe('main/index.js');
    expect(log).toEqual([]);
  });

  it('reports each folder it could not use: a broken manifest, a refused one, one it cannot read, a whole root', async () => {
    plugin(builtinRoot, 'broken', '{');
    plugin(builtinRoot, 'refused', { apiVersion: 'x' });
    plugin(builtinRoot, 'renamed', { id: 'other' });
    // A folder in the manifest's place stands for a file that is there and cannot be read.
    fs.mkdirSync(path.join(builtinRoot, 'locked', 'plugin.json'), { recursive: true });
    plugin(builtinRoot, 'tasks');
    fs.mkdirSync(path.join(builtinRoot, 'settings-of-a-removed-one'));
    expect(summary(await discover())).toEqual(['tasks:active:builtin']);
    expect(skipped).toEqual(['broken', 'locked', 'refused', 'renamed'].map((name) => path.join(builtinRoot, name)));
    expect(log).toHaveLength(4);

    const read = vi.spyOn(fs.promises, 'readdir').mockRejectedValueOnce(Object.assign(new Error('no'), { code: 'EPERM' }));
    skipped = [];
    await discover();
    read.mockRestore();
    expect(skipped).toEqual([builtinRoot]);
  });

  it('does not look at the extra root unless one is given', async () => {
    plugin(extraRoot, 'fixture');
    await expect(discover([], null)).resolves.toEqual([]);
    await expect(discover([], '')).resolves.toEqual([]);
  });

  it('lets a built-in win over a user plugin of the same id', async () => {
    plugin(builtinRoot, 'tags', { version: '2.0.0' });
    plugin(userRoot, 'tags', { version: '9.9.9' });

    const found = await discover();

    expect(summary(found)).toEqual(['tags:active:builtin']);
    expect(found[0].manifest.version).toBe('2.0.0');
    expect(log).toHaveLength(1);
    expect(log[0]).toContain('duplicate id "tags"');
  });

  it('keeps a switched-off plugin in the list, marked disabled', async () => {
    plugin(builtinRoot, 'git');
    plugin(builtinRoot, 'tags');

    expect(summary(await discover(['git', 'unknown-id']))).toEqual(['git:disabled:builtin', 'tags:active:builtin']);
  });

  it('keeps a plugin off by default off until the owner switches it on (SDK 1.102, req-601c)', async () => {
    plugin(builtinRoot, 'terminal', { defaultEnabled: false });

    expect(summary(await discover())).toEqual(['terminal:disabled:builtin']);
    expect(summary(await discover([], extraRoot, ['terminal']))).toEqual(['terminal:active:builtin']);
    // Switched off wins over switched on.
    expect(summary(await discover(['terminal'], extraRoot, ['terminal']))).toEqual(['terminal:disabled:builtin']);
  });

  it('marks a plugin built for another API version, with the reason', async () => {
    plugin(userRoot, 'old', { apiVersion: PLUGIN_API_VERSION.major + 1 });

    const [found] = await discover();

    expect(found.status).toBe('incompatible');
    expect(found.error).toBe(`Plugin old needs plugin SDK ${PLUGIN_API_VERSION.major + 1}.0. This Drey has ${PLUGIN_API_VERSION.major}.${PLUGIN_API_VERSION.minor}.`);
    // Switched off wins: nothing to report about a plugin that is not loaded anyway.
    expect((await discover(['old']))[0].status).toBe('disabled');
  });

  it('marks a plugin that needs a newer minor or a newer Drey, with both versions, and logs it', async () => {
    const { major, minor } = PLUGIN_API_VERSION;
    plugin(userRoot, 'ahead', { apiVersion: undefined, requires: { sdk: `${major}.${minor + 1}` } });
    plugin(userRoot, 'drey-ahead', { apiVersion: undefined, requires: { sdk: `${major}.${minor}`, drey: '0.9' } });
    plugin(userRoot, 'fits', { apiVersion: undefined, requires: { sdk: `${major}.${minor}`, drey: '0.8' } });

    const found = await discover();

    expect(summary(found)).toEqual(['ahead:incompatible:user', 'drey-ahead:incompatible:user', 'fits:active:user']);
    expect(found[0].error).toBe(`Plugin ahead needs plugin SDK ${major}.${minor + 1}. This Drey has ${major}.${minor}.`);
    expect(found[1].error).toBe('Plugin drey-ahead needs Drey 0.9. This is Drey 0.8.1.');
    expect(log.join('\n')).toContain(found[1].error);
  });

  it('lets the development folder win over a built-in and an installed plugin, in their place, and logs it', async () => {
    plugin(builtinRoot, 'tags', { version: '2.0.0' });
    plugin(builtinRoot, 'tasks');
    plugin(userRoot, 'mine', { version: '1.0.0' });
    plugin(extraRoot, 'tags', { version: '3.0.0' });
    plugin(extraRoot, 'mine', { version: '1.1.0' });
    plugin(extraRoot, 'new');

    const found = await discover();

    expect(found.map((p) => [p.manifest.id, p.manifest.version, p.builtin, p.development, p.replacesBuiltin])).toEqual([
      ['tags', '3.0.0', false, true, true],
      ['tasks', '1.0.0', true, false, false],
      ['mine', '1.1.0', false, true, false],
      ['new', '1.0.0', false, true, false],
    ]);
    expect(found[0].rootDir).toBe(path.join(extraRoot, 'tags'));
    expect(log).toEqual([
      `plugin: "mine" is loaded from the development folder ${path.join(extraRoot, 'mine')} instead of ${path.join(userRoot, 'mine')}`,
      `plugin: "tags" is loaded from the development folder ${path.join(extraRoot, 'tags')} instead of ${path.join(builtinRoot, 'tags')}`,
    ]);
  });

  it('skips and logs what it cannot use, without throwing', async () => {
    plugin(userRoot, 'broken-json', '{ not json');
    plugin(userRoot, 'no-name', { name: '' });
    plugin(userRoot, 'folder-name', { id: 'other-id' });
    plugin(userRoot, 'escapes-main', { main: '../../outside.js' });
    plugin(userRoot, 'escapes-css', { css: ['ok.css', 'C:\\Windows\\x.css'] });
    plugin(userRoot, 'escapes-renderer', { renderer: '/abs/index.js' });
    plugin(userRoot, 'good');

    const found = await discover();

    expect(summary(found)).toEqual(['good:active:user']);
    expect(log).toHaveLength(6);
    expect(log.join('\n')).toContain('is not valid JSON');
    expect(log.join('\n')).toContain('does not match folder name "folder-name"');
    expect(log.join('\n')).toContain('unsafe entry path "../../outside.js"');
    expect(log.join('\n')).toContain('unsafe renderer path "/abs/index.js"');
  });
});
