import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { build, type Plugin } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PluginManifest } from '../../shared/plugin-api';
import { PluginHost, type PluginHostDeps } from './plugin-host';

vi.mock('electron', () => ({ app: { getVersion: () => '0.8.1', getPath: () => '' }, dialog: {}, shell: {}, webContents: { fromId: () => undefined }, BrowserWindow: { getAllWindows: () => [] } }));

/**
 * A Drey whose folder holds no Crew: every other shipped plugin with its real manifest, its real texts and its real
 * main code, bundled from its sources, starts in the real `PluginHost`.
 *
 * Not proved here: what a plugin does after its start, for the services behind the host (vaults, models, windows)
 * answer nothing; and that a checkout without Crew's folders installs, type-checks and builds. The renderer side is
 * `src/app/plugin-host/without-crew.spec.ts`.
 */
const REPO = path.resolve(__dirname, '../..');
const CREW = ['plugins/tickets/', 'packages/tickets-engine/', 'apps/mission-control/', 'libs/mission-ui/'];
const IDS = fs.readdirSync(path.join(REPO, 'plugins')).filter((id) => id !== 'tickets' && fs.existsSync(path.join(REPO, 'plugins', id, 'plugin.json')));
const manifestOf = (id: string): PluginManifest => JSON.parse(fs.readFileSync(path.join(REPO, 'plugins', id, 'plugin.json'), 'utf8')) as PluginManifest;

/** Every part is callable and answers nothing, except what `base` names. */
function quiet<T extends object>(base: T): T {
  const stub = (): unknown => new Proxy(() => undefined, { get: (_target, key) => (key === 'then' ? undefined : stub()), apply: () => undefined });
  return new Proxy(base, { get: (target, key) => (key in target ? (target as Record<PropertyKey, unknown>)[key] : stub()) });
}

/** Electron answers nothing in here, and a package is taken from the checkout: the bundle lies outside it. */
const outside: Plugin = {
  name: 'outside',
  setup(at) {
    at.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }));
    at.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
      contents: `
        const stub = () => new Proxy(function () {}, { get: (_t, key) => (key === 'then' ? undefined : stub()), apply: () => undefined });
        const names = ['BrowserWindow', 'Menu', 'WebContentsView', 'clipboard', 'dialog', 'ipcMain', 'nativeImage', 'net', 'powerMonitor', 'protocol', 'screen', 'session', 'shell', 'utilityProcess', 'webContents'];
        module.exports = { ...Object.fromEntries(names.map((name) => [name, stub()])), app: { getPath: () => process.env.HOME, getAppPath: () => process.env.HOME, getVersion: () => '0.8.1', on: () => undefined, isPackaged: true } };`,
    }));
    at.onResolve({ filter: /^[^./]/ }, ({ path: name, kind }) =>
      kind === 'entry-point' || name.startsWith('node:') || path.isAbsolute(name) ? undefined : { path: require.resolve(name, { paths: [REPO] }), external: true });
  },
};

describe('Drey without Crew', () => {
  const kept = { USERPROFILE: process.env['USERPROFILE'], HOME: process.env['HOME'] };
  /** The source files each side of each plugin is made of. */
  const inputs = new Map<string, readonly string[]>();
  let root = '';

  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-without-crew-'));
    // No plugin reads or writes the owner's own folders from here.
    process.env['USERPROFILE'] = process.env['HOME'] = root;
    // A dynamic import: this spec is CommonJS, the build script an ES module.
    const { pluginStringsText } = await import('../../scripts/plugin-strings.mjs');
    await Promise.all(IDS.map((id) => bundle(id, pluginStringsText(REPO, path.join(REPO, 'plugins', id)) ?? '{}')));
  });

  async function bundle(id: string, texts: string): Promise<void> {
    const manifest = manifestOf(id);
    const out = path.join(root, 'plugins', id);
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'plugin.json'), JSON.stringify(manifest));
    fs.writeFileSync(path.join(out, 'strings.en.json'), texts);
    for (const [file, source, format] of [[manifest.main, 'main/index.ts', 'cjs'], [manifest.renderer, 'renderer/index.ts', 'esm']] as const) {
      if (file !== undefined) {
        const done = await build({ absWorkingDir: REPO, entryPoints: [`plugins/${id}/${source}`], outfile: path.join(out, file), bundle: true, format, platform: 'node', target: 'node22', logLevel: 'silent', metafile: true, plugins: [outside] });
        inputs.set(`${id}/${source}`, Object.keys(done.metafile.inputs));
      }
    }
  }

  afterAll(() => {
    for (const [key, value] of Object.entries(kept)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('starts the real main code of every other shipped plugin, none of them missing it', async () => {
    const clearPlugin = (): void => undefined;
    const settings = quiet({ plugins: { disabled: [], enabled: [...IDS] } });
    const host = new PluginHost(quiet({
      builtinRoot: path.join(root, 'plugins'),
      userRoot: path.join(root, 'user'),
      extraRoot: null,
      appConfig: quiet({ get: () => settings, onChange: () => () => undefined }),
      vaultManager: quiet({ listVaults: () => [], listAllVaults: () => [], listWorkspaces: () => [] }),
      managedVaults: quiet({ clearPlugin }),
      documentRoutes: quiet({ clearPlugin }),
      dreyService: quiet({ register: () => quiet({}) }),
      getMainWindow: () => null, pluginsFor: () => ({}),
      limits: undefined,
      baseParts: undefined,
      ownerChats: undefined,
      log: () => undefined,
    }) as unknown as PluginHostDeps);
    try {
      await host.discoverAndActivate();
      expect(IDS.length).toBeGreaterThan(10);
      expect(host.listForRenderer().filter((plugin) => plugin.status !== 'active').map((plugin) => [plugin.id, plugin.error])).toEqual([]);
      expect(host.listForRenderer().map((plugin) => plugin.id).sort()).toEqual([...IDS].sort());
    } finally {
      await host.deactivateAll();
    }
  });

  it('no code of theirs, main or renderer, comes from a folder that goes with Crew', () => {
    const reached = [...inputs].flatMap(([side, files]) => files.filter((file) => CREW.some((folder) => file.startsWith(folder))).map((file) => `${side}: ${file}`));
    expect(inputs.size).toBeGreaterThan(20);
    expect(reached).toEqual([]);
  });
});
