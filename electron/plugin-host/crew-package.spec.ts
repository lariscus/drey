import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../../shared/i18n';
import { PLUGIN_API_VERSION, type PluginManifest } from '../../shared/plugin-api';
import { writePluginZip } from '../../test-support/plugin-zip';
import { developmentStandIns, type DevelopmentStandIns } from '../development-stand-ins';
import { PluginHost, type PluginHostDeps } from './plugin-host';
import { PluginInstaller } from './plugin-installer';
import { RESERVED_TEXT_AREAS } from './reserved-text-areas';

vi.mock('electron', () => ({ app: { isPackaged: true, getVersion: () => '0.8.1', getPath: () => '' }, dialog: {}, shell: {}, webContents: { fromId: () => undefined }, BrowserWindow: { getAllWindows: () => [] } }));

/**
 * Crew as a plugin of its own: a package under its name, with the text areas Drey reserves for it, goes through the
 * installer into a temporary user folder, and a Drey that does not ship it loads it from there.
 */
const MANIFEST = {
  id: 'tickets',
  name: 'Crew',
  version: '1.0.0',
  requires: { sdk: `${PLUGIN_API_VERSION.major}.${PLUGIN_API_VERSION.minor}` },
  main: 'main/index.js',
  renderer: 'renderer/index.js',
  css: ['renderer/board.css'],
  textAreas: RESERVED_TEXT_AREAS.textAreas,
} as unknown as PluginManifest;
const TEXTS = { 'tickets.title': 'Crew', 'chat.run.placeholder_worker': 'Message the agent…', 'chat.run.placeholder_named': 'Message {name}…' };

let tmp = '';
let hosts: PluginHost[] = [];
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-crew-package-')); });
afterEach(async () => {
  await Promise.all(hosts.map((host) => host.deactivateAll()));
  hosts = [];
  for (const id of ['tickets', 'rival', 'plan', 'second']) i18n.unregisterCatalog(id);
  fs.rmSync(tmp, { recursive: true, force: true });
});

function hostOver(extraRoot: string | null = null, ownsUserData = true): PluginHost {
  const clearPlugin = (): void => undefined;
  const host = new PluginHost({
    builtinRoot: path.join(tmp, 'builtin'),
    userRoot: path.join(tmp, 'user'),
    extraRoot,
    ownsUserData,
    appConfig: { get: () => ({ plugins: { disabled: [], enabled: [] } }) },
    vaultManager: {},
    managedVaults: { clearPlugin },
    documentRoutes: { clearPlugin },
    getMainWindow: () => null, pluginsFor: () => ({}),
    log: () => undefined,
  } as unknown as PluginHostDeps);
  hosts.push(host);
  return host;
}

function crewPackage(manifest: PluginManifest = MANIFEST): string {
  return writePluginZip(path.join(tmp, 'crew.zip'), {
    'plugin.json': JSON.stringify(manifest),
    'strings.en.json': JSON.stringify(TEXTS),
    'main/index.js': 'exports.default = { activate() {} };',
    'renderer/index.js': '',
    ...Object.fromEntries((manifest.css ?? []).map((sheet) => [sheet, ''])),
  });
}

const install = async (manifest?: PluginManifest) =>
  new PluginInstaller({ userRoot: path.join(tmp, 'user'), pluginHost: hostOver(), dreyVersion: '0.8.1', log: () => undefined }).install(crewPackage(manifest));

const installOther = (id: string, manifest: Partial<PluginManifest>, texts: Record<string, string>) => {
  const zip = writePluginZip(path.join(tmp, id + '.zip'), {
    'plugin.json': JSON.stringify({ id, name: id, version: '1', requires: MANIFEST.requires, ...manifest }),
    'strings.en.json': JSON.stringify(texts),
  });
  return new PluginInstaller({ userRoot: path.join(tmp, 'user'), pluginHost: hostOver(), dreyVersion: '0.8.1', log: () => undefined }).install(zip);
};

/** A plugin of somebody else, in the user folder, that claims a text area. */
function rival(area = 'concept'): void {
  const folder = path.join(tmp, 'user', 'rival');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'plugin.json'), JSON.stringify({ id: 'rival', name: 'Rival', version: '1', requires: MANIFEST.requires, textAreas: [area] }));
  fs.writeFileSync(path.join(folder, 'strings.en.json'), JSON.stringify({ [area + '.title']: 'Mine' }));
}

async function started(): Promise<Record<string, ReturnType<PluginHost['listForRenderer']>[number]>> {
  const host = hostOver();
  await host.discoverAndActivate();
  return Object.fromEntries(host.listForRenderer().map((plugin) => [plugin.id, plugin]));
}

describe('Crew as an installed plugin', () => {
  it('installs over the settings it had as a shipped plugin, is found in the user folder and brings its texts', async () => {
    const folder = path.join(tmp, 'user', 'tickets');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'config.json'), '{"service":"on"}');

    await expect(install()).resolves.toMatchObject({ status: 'installed', pluginId: 'tickets', pluginName: 'Crew' });
    const crew = (await started())['tickets'];

    expect(crew).toMatchObject({ status: 'active', builtin: false, rendererUrl: 'plugin://tickets/renderer/index.js' });
    expect(crew.error).toBeUndefined();
    expect(crew.messages).toMatchObject({ 'chat.run.placeholder_worker': 'Message the agent…' });
    expect(i18n.lookup('chat.run.placeholder_named', { name: 'Ada' })).toBe('Message Ada…');
    expect(fs.readFileSync(path.join(folder, 'config.json'), 'utf8')).toBe('{"service":"on"}');
  });

  it('is refused without its declared areas, shipped or installed alike, and the other plugins go on', async () => {
    await install();
    fs.writeFileSync(path.join(tmp, 'user', 'tickets', 'plugin.json'), JSON.stringify({ ...MANIFEST, textAreas: undefined }));
    rival('drawer');
    fs.cpSync(path.join(tmp, 'user', 'tickets'), path.join(tmp, 'builtin', 'tickets'), { recursive: true });
    for (const shipped of [true, false]) {
      if (!shipped) fs.rmSync(path.join(tmp, 'builtin'), { recursive: true });
      const listed = await started();
      expect(listed['tickets']).toMatchObject({ status: 'failed', builtin: shipped, error: expect.stringMatching(/^Crew brings the text \S+, which is outside its text areas\. /) });
      expect(listed['rival']).toMatchObject({ status: 'active' });
    }
  });

  it('keeps its areas: with Crew shipped, an installed plugin that claims one is refused', async () => {
    await install();
    fs.cpSync(path.join(tmp, 'user', 'tickets'), path.join(tmp, 'builtin', 'tickets'), { recursive: true });
    rival();
    const listed = await started();
    expect(listed['tickets']).toMatchObject({ status: 'active', builtin: true });
    expect(listed['rival']).toMatchObject({ status: 'failed', error: expect.stringContaining('Rival claims the text area concept, which belongs to Crew.') });
  });
});

describe('two plugins that meet in one text area', () => {
  it('an installed plugin named like an area of Crew is refused, and Crew runs, shipped or installed', async () => {
    await install();
    const folder = path.join(tmp, 'user', 'plan');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'plugin.json'), JSON.stringify({ id: 'plan', name: 'Plan', version: '1', requires: MANIFEST.requires }));
    fs.writeFileSync(path.join(folder, 'strings.en.json'), '{"plan.title":"Plan"}');
    for (const shipped of [false, true]) {
      if (shipped) fs.cpSync(path.join(tmp, 'user', 'tickets'), path.join(tmp, 'builtin', 'tickets'), { recursive: true });
      const listed = await started();
      expect(listed['tickets']).toMatchObject({ status: 'active', builtin: shipped });
      expect(listed['plan']).toMatchObject({ status: 'failed', error: expect.stringContaining('Plan claims the text area plan, which belongs to Crew.') });
    }
  });

  it('the installer refuses the newcomer with its sentence and installs nothing, also beside one installed in the same session', async () => {
    await expect(installOther('plan', {}, { 'plan.title': 'Plan' })).resolves.toMatchObject({ status: 'error', message: expect.stringContaining('plan claims the text area plan, which belongs to Crew.') });
    await expect(installOther('second', { textAreas: ['drawer'] }, { 'drawer.title': 'Mine' })).resolves.toMatchObject({ status: 'installed' });
    await expect(installOther('rival', { textAreas: ['drawer.menu'] }, {})).resolves.toMatchObject({ status: 'error', message: expect.stringContaining('rival claims the text area drawer.menu, which belongs to second.') });
    await expect(installOther('second', { textAreas: ['drawer'] }, { 'drawer.title': 'Mine' })).resolves.toMatchObject({ status: 'installed', upgraded: true });
    expect(fs.readdirSync(path.join(tmp, 'user'))).toEqual(['second']);
  });

  it('a package with a broken text keeps the version that runs', async () => {
    await installOther('second', {}, { 'second.title': 'Good' });
    await expect(installOther('second', {}, { 'second.title': '{broken' })).resolves.toMatchObject({ status: 'error', reason: 'invalid-manifest' });
    expect(fs.readFileSync(path.join(tmp, 'user', 'second', 'strings.en.json'), 'utf8')).toContain('Good');
  });
});

describe('the start of Drey', () => {
  it('beside another Drey on the same user data leaves an install alone that may be under way there', async () => {
    const staging = path.join(tmp, 'user', '.staging-tickets');
    fs.mkdirSync(staging, { recursive: true });
    await hostOver(null, false).discoverAndActivate();
    expect(fs.existsSync(staging)).toBe(true);
    await hostOver().discoverAndActivate();
    expect(fs.existsSync(staging)).toBe(false);
  });

  it('puts back a plugin whose upgrade was cut off, before it looks for plugins', async () => {
    await install();
    fs.renameSync(path.join(tmp, 'user', 'tickets'), path.join(tmp, 'user', '.previous-tickets'));
    expect((await started())['tickets']).toMatchObject({ status: 'active' });
  });
});

describe('a development folder that stands in for a shipped plugin', () => {
  it('keeps the id shipped: no install under it, no Remove of its settings', async () => {
    for (const root of ['builtin', 'extra']) {
      fs.mkdirSync(path.join(tmp, root, 'tickets'), { recursive: true });
      fs.writeFileSync(path.join(tmp, root, 'tickets', 'plugin.json'), JSON.stringify({ ...MANIFEST, main: undefined, version: root }));
    }
    const host = hostOver(path.join(tmp, 'extra'));
    await host.discoverAndActivate();
    expect(host.listForRenderer()[0]).toMatchObject({ version: 'extra', builtin: false, development: { folder: path.join(tmp, 'extra', 'tickets'), replacesBuiltin: true } });

    const told: DevelopmentStandIns[] = [];
    developmentStandIns.listen((items) => told.push(...items));
    expect(told).toEqual([{ folder: path.join(tmp, 'extra'), names: ['Crew'] }]);

    const installer = new PluginInstaller({ userRoot: path.join(tmp, 'user'), pluginHost: host, dreyVersion: '0.8.1', log: () => undefined });
    await expect(installer.install(crewPackage())).resolves.toMatchObject({ status: 'error', reason: 'builtin-collision' });
    await expect(installer.uninstall('tickets')).resolves.toMatchObject({ status: 'error', reason: 'builtin' });
  });
});
