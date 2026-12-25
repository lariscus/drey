import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PluginManifest } from '../../shared/plugin-api';
import { catalogKeys } from '../../shared/i18n';
import { readPluginCatalog, TextAreas } from './plugin-catalog';
import { RESERVED_TEXT_AREAS } from './reserved-text-areas';

const REPO = path.join(__dirname, '..', '..');

type Owner = Pick<PluginManifest, 'id' | 'name' | 'textAreas'>;
const PLUGIN: Owner = { id: 'test-plugin', name: 'Test' };
const OTHER: Owner = { id: 'other', name: 'Other', textAreas: ['shelf.menu'] };

describe('plugin package catalogs', () => {
  let root: string;
  beforeEach(async () => { root = await mkdtemp(path.join(tmpdir(), 'drey-plugin-catalog-')); });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  const read = async (plugin: Owner, messages: Record<string, unknown>, areas = new TextAreas([[OTHER], [plugin]], ['editor.save'])) => {
    await writeFile(path.join(root, 'strings.en.json'), JSON.stringify(messages));
    return readPluginCatalog(root, plugin, areas);
  };

  it('accepts a package with no catalog', async () => {
    await expect(readPluginCatalog(root, PLUGIN, new TextAreas([[PLUGIN]]))).resolves.toBeUndefined();
  });

  it('loads ICU messages under the plugin id, written with a hyphen or an underscore', async () => {
    const messages = { 'test_plugin.files': '{n, plural, one {# file} other {# files}}', 'test-plugin.title': 'Files' };
    await expect(read(PLUGIN, messages)).resolves.toEqual(messages);
  });

  it.each([{ 'test_plugin.label': '{broken' }, { 'test_plugin.label': 2 }])('rejects invalid messages', async (messages) => {
    await expect(read(PLUGIN, messages)).rejects.toThrow();
  });

  it('says the rule and the nearest allowed key for a key in another form', async () => {
    await expect(read(PLUGIN, { 'test-plugin.putOff': 'Put off' })).rejects.toThrow('may join words with single underscores. Allowed is test-plugin.put_off.');
    await expect(read(PLUGIN, { 'test_plugin.2nd-Try.': 'Try' })).rejects.toThrow('Allowed is test_plugin.nd_try.');
    await expect(read(PLUGIN, { 'test-plugin': 'Test' })).rejects.toThrow('Allowed is test-plugin.title.');
  });

  it('loads the keys of a declared area: the area itself and what is under it, no neighbour with a longer name', async () => {
    const plugin = { ...PLUGIN, textAreas: ['shelf.send_back'] };
    const messages = { 'shelf.send_back': 'Send back', 'shelf.send_back.hint': 'With comments' };
    await expect(read(plugin, messages)).resolves.toEqual(messages);
    await expect(read(plugin, { 'shelf.send_back_all': 'All' })).rejects.toThrow('Test brings the text shelf.send_back_all, which is outside its text areas.');
  });

  it('refuses a key outside the areas of the plugin', async () => {
    await expect(read(PLUGIN, { 'shelf.title': 'Board' })).rejects.toThrow('Test brings the text shelf.title, which is outside its text areas.');
    await expect(read(PLUGIN, { 'editor.save': 'Override' })).rejects.toThrow('Test brings the text editor.save, which is outside its text areas.');
  });

  it('refuses an area that holds a key of the core', async () => {
    for (const area of ['editor', 'editor.save']) {
      await expect(read({ ...PLUGIN, textAreas: [area] }, {})).rejects.toThrow(`Test claims the text area ${area}, which belongs to Drey.`);
    }
  });

  it('refuses the id area of another plugin, also of one that comes later in the same group', async () => {
    const plugin = { ...PLUGIN, textAreas: ['other.menu'] };
    await expect(read(plugin, {}, new TextAreas([[plugin, OTHER]]))).rejects.toThrow('Test claims the text area other.menu, which belongs to Other.');
  });

  it('refuses the newcomer whose id lies in the area of a plugin that was there, never that plugin', async () => {
    const shelf = { id: 'shelf', name: 'Shelf' };
    const areas = new TextAreas([[OTHER], [shelf]], []);
    await expect(read(shelf, { 'shelf.title': 'Shelf' }, areas)).rejects.toThrow('Shelf claims the text area shelf, which belongs to Other.');
    await expect(read(OTHER, { 'shelf.menu.open': 'Open' }, areas)).resolves.toEqual({ 'shelf.menu.open': 'Open' });
  });

  it('a refused plugin takes nothing from the ones behind it', async () => {
    const refused = { id: 'refused', name: 'Refused', textAreas: ['drawer', 'shelf'] };
    const plugin = { ...PLUGIN, textAreas: ['drawer'] };
    await expect(read(plugin, { 'drawer.title': 'Drawer' }, new TextAreas([[OTHER], [refused], [plugin]], []))).resolves.toEqual({ 'drawer.title': 'Drawer' });
  });

  it('keeps the areas of Crew for Crew, whether it is there or not', async () => {
    const plan = { id: 'plan', name: 'Plan' };
    await expect(read(plan, { 'plan.title': 'Plan' }, new TextAreas([[plan]]))).rejects.toThrow('Plan claims the text area plan, which belongs to Crew.');
  });

  it('no text of Drey lies in a reserved area: an installed Crew would be refused for it', () => {
    const reserved = RESERVED_TEXT_AREAS.textAreas ?? [];
    expect(reserved.length).toBeGreaterThan(50);
    expect(catalogKeys().filter((key) => reserved.some((area) => key === area || key.startsWith(area + '.')))).toEqual([]);
  });

  it('refuses an area another plugin has claimed, wider and narrower ones too', async () => {
    const areasFor = (plugin: Owner): TextAreas => new TextAreas([[OTHER], [plugin]], []);
    for (const area of ['shelf', 'shelf.menu', 'shelf.menu.open']) {
      const plugin = { ...PLUGIN, textAreas: [area] };
      await expect(read(plugin, {}, areasFor(plugin))).rejects.toThrow(`Test claims the text area ${area}, which belongs to Other.`);
    }
    const beside = { ...PLUGIN, textAreas: ['shelf.menus'] };
    await expect(read(beside, {}, areasFor(beside))).resolves.toEqual({});
  });

  // What the build ships, written by the function scripts/build-plugins.mjs calls: the tickets plugin's strings
  // with the crew catalog merged in, every other plugin's file as it is. All of them beside each other and the
  // real core catalog, so an area that meets another one fails here and not in Settings.
  it('takes every shipped catalog, all plugins side by side', async () => {
    // A dynamic import: this spec is CommonJS, the build script an ES module.
    const { pluginStringsText } = await import('../../scripts/plugin-strings.mjs');
    const files = readdirSync(path.join(REPO, 'plugins')).map((id) => path.join(REPO, 'plugins', id, 'plugin.json')).filter((file) => existsSync(file));
    const manifests = files.map((file) => JSON.parse(readFileSync(file, 'utf8')) as PluginManifest);
    expect(manifests.length).toBeGreaterThan(10);
    const areas = new TextAreas([manifests]);
    for (const manifest of manifests) {
      const shipped = pluginStringsText(REPO, path.join(REPO, 'plugins', manifest.id));
      if (shipped === undefined) throw new Error('no strings for ' + manifest.id);
      await writeFile(path.join(root, 'strings.en.json'), shipped);
      await expect(readPluginCatalog(root, manifest, areas)).resolves.toEqual(JSON.parse(shipped));
    }
  });
});
