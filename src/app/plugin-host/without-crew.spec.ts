// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import type { PluginDescriptorForRenderer } from '../../../shared/plugin-api/renderer';
import { SERVICE_STOPPED } from '../../../shared/service-settings';
import { DockService, WidgetRegistryService } from '../dock';
import { KeybindingService } from '../keybindings';
import { SettingsCategoryRegistry } from '../settings/settings-registry.service';
import { ViewService } from '../views';
import { PLUGIN_MODULE_LOADER } from './plugin-module-loader';
import { PluginHostService } from './plugin-host.service';
import { bundledPluginCatalogs } from '../../../test-support/plugin-catalogs';
/* eslint-disable @typescript-eslint/no-restricted-imports -- this spec alone puts the real plugins into the real host; the base still imports none */
import architectureManifest from '../../../plugins/architecture/plugin.json';
import assistantManifest from '../../../plugins/assistant/plugin.json';
import backlinksManifest from '../../../plugins/backlinks/plugin.json';
import blenderBridgeManifest from '../../../plugins/blender-bridge/plugin.json';
import browserManifest from '../../../plugins/browser/plugin.json';
import drawioManifest from '../../../plugins/drawio/plugin.json';
import gitManifest from '../../../plugins/git/plugin.json';
import modelViewerManifest from '../../../plugins/model-viewer/plugin.json';
import ocrManifest from '../../../plugins/ocr/plugin.json';
import outlineManifest from '../../../plugins/outline/plugin.json';
import sampleManifest from '../../../plugins/sample/plugin.json';
import tagsManifest from '../../../plugins/tags/plugin.json';
import tasksManifest from '../../../plugins/tasks/plugin.json';
import templatesManifest from '../../../plugins/templates/plugin.json';
import terminalManifest from '../../../plugins/terminal/plugin.json';
import voiceManifest from '../../../plugins/voice/plugin.json';

/** Every other shipped plugin: its real manifest and its real renderer code. */
const SHIPPED: Readonly<Record<string, readonly [manifest: object, load: () => Promise<unknown>]>> = {
  'architecture': [architectureManifest, () => import('../../../plugins/architecture/renderer/index')],
  'assistant': [assistantManifest, () => import('../../../plugins/assistant/renderer/index')],
  'backlinks': [backlinksManifest, () => import('../../../plugins/backlinks/renderer/index')],
  'blender-bridge': [blenderBridgeManifest, () => import('../../../plugins/blender-bridge/renderer/index')],
  'browser': [browserManifest, () => import('../../../plugins/browser/renderer/index')],
  'drawio': [drawioManifest, () => import('../../../plugins/drawio/renderer/index')],
  'git': [gitManifest, () => import('../../../plugins/git/renderer/index')],
  'model-viewer': [modelViewerManifest, () => import('../../../plugins/model-viewer/renderer/index')],
  'ocr': [ocrManifest, () => import('../../../plugins/ocr/renderer/index')],
  'outline': [outlineManifest, () => import('../../../plugins/outline/renderer/index')],
  'sample': [sampleManifest, () => import('../../../plugins/sample/renderer/index')],
  'tags': [tagsManifest, () => import('../../../plugins/tags/renderer/index')],
  'tasks': [tasksManifest, () => import('../../../plugins/tasks/renderer/index')],
  'templates': [templatesManifest, () => import('../../../plugins/templates/renderer/index')],
  'terminal': [terminalManifest, () => import('../../../plugins/terminal/renderer/index')],
  'voice': [voiceManifest, () => import('../../../plugins/voice/renderer/index')],
};
/* eslint-enable @typescript-eslint/no-restricted-imports */

/** What Drey stored while Crew was there: its panel open in Notes, and its Work view in front. */
const layout = (open: Record<string, boolean>) => ({
  dock: { left: ['calendar', 'files', 'git', 'tickets', 'crew'], right: ['find', 'outline', 'assistant'], bottom: [] },
  flexes: { tickets: 340 },
  open,
  collapsed: {},
  leftW: 320,
  rightW: 360,
  bottomH: 280,
  foldedSides: [],
});
const STORED = { active: 'tickets.work', views: { notes: layout({ calendar: true, files: true, tickets: true }), 'tickets.work': layout({ tickets: true, assistant: true }) }, frame: 4 };

const descriptorOf = (id: string): PluginDescriptorForRenderer => ({
  id,
  name: id,
  version: '1.0.0',
  status: 'active',
  manifest: SHIPPED[id]![0] as PluginDescriptorForRenderer['manifest'],
  rendererUrl: `plugin://${id}/renderer/index.js`,
  css: [],
  messages: {},
  builtin: true,
});

/**
 * The renderer without Crew: the real code of every other shipped plugin starts in the real `PluginHostService` and
 * registers with the real docks, views and settings. Main answers nothing, and no panel is drawn, so what a plugin
 * does with an answer, and what it looks like, is not proved here. The main side is
 * `electron/plugin-host/without-crew.process.spec.ts`.
 */
describe('the window without Crew, over what was stored with it', () => {
  beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem('drey.dock', JSON.stringify(STORED));
    const answer = (name: string | symbol) =>
      name === 'serviceStatus' ? () => Promise.resolve(SERVICE_STOPPED) :
      name === 'getOfferedPlugins' ? () => Promise.resolve({ plugins: [], run: null, failed: null }) :
      name === 'getAppInfo' ? () => Promise.resolve({ appVersion: '0.8.1' }) :
      name === 'listPlugins' ? () => Promise.resolve(Object.keys(SHIPPED).map(descriptorOf)) : String(name).startsWith('on') ? () => () => undefined : () => Promise.resolve(/list/i.test(String(name)) ? [] : null);
    (window as unknown as { dreyApi: unknown }).dreyApi = new Proxy({}, { get: (_target, name) => answer(name) });
    TestBed.configureTestingModule({ providers: [{ provide: PLUGIN_MODULE_LOADER, useValue: { load: (url: string) => SHIPPED[new URL(url).hostname]![1]() } }] });
    const views = TestBed.inject(ViewService);
    await TestBed.inject(PluginHostService).loadAll();
    views.settleStartup();
    TestBed.tick();
  });

  afterEach(() => localStorage.clear());

  it('starts every other shipped plugin', () => {
    expect(Object.keys(SHIPPED).sort()).toEqual(Object.keys(bundledPluginCatalogs).filter((id) => id !== 'tickets').sort());
    expect(TestBed.inject(PluginHostService).plugins().filter((plugin) => plugin.status !== 'active').map((plugin) => [plugin.id, plugin.error])).toEqual([]);
    expect(TestBed.inject(WidgetRegistryService).allWidgetIds()).toEqual(expect.arrayContaining(['git', 'find', 'outline', 'backlinks', 'assistant', 'terminal']));
  });

  it('opens in Notes, with the panels that are there', () => {
    expect(TestBed.inject(ViewService).activeId()).toBe('notes');
    const dock = TestBed.inject(DockService);
    expect(dock.leftIds()).toEqual(expect.arrayContaining(['calendar', 'files', 'git']));
    expect([...dock.leftIds(), ...dock.rightIds()]).not.toContain('tickets');
  });

  it('keeps what the stored layouts say of its panels and of its view, through a change of the docks', () => {
    const dock = TestBed.inject(DockService);
    dock.move('files', 'right', 0);
    TestBed.tick();
    const stored = JSON.parse(localStorage.getItem('drey.dock')!) as typeof STORED;
    expect(stored.views.notes.dock.left).toEqual(expect.arrayContaining(['tickets', 'crew']));
    expect(stored.views.notes.open['tickets']).toBe(true);
    expect(stored.views['tickets.work']).toMatchObject({ open: { tickets: true, assistant: true } });

    TestBed.inject(WidgetRegistryService).registerPluginWidget({ id: 'tickets', title: 'Work', defaultDock: 'left', defaultOpen: false, defaultFlex: 1, order: 70, mount: () => () => undefined });
    TestBed.tick();
    expect(dock.leftIds()).toContain('tickets');
    expect(dock.closed('tickets')).toBe(false);
  });

  it('Settings lists its pages, and none for Drey Service, which has nothing to run', async () => {
    await TestBed.inject(SettingsCategoryRegistry).lookForService();
    const ids = TestBed.inject(SettingsCategoryRegistry).categories().map((category) => category.id);
    expect(ids).toEqual(expect.arrayContaining(['vault', 'appearance', 'assistant', 'widgets', 'about']));
    expect(ids).not.toContain('service');
  });

  it('names nothing of Crew: no command, no panel, no page', () => {
    const words = [
      ...TestBed.inject(KeybindingService).all().map((command) => command.label),
      ...TestBed.inject(WidgetRegistryService).widgets().map((widget) => widget.title),
      ...TestBed.inject(SettingsCategoryRegistry).searchSources().flatMap((page) => [page.label, page.hint, ...(page.entries ?? []).map((entry) => `${entry.label} ${entry.description ?? ''}`)]),
    ];
    expect(words.filter((word) => /\bcrew\b|ticket|\bbuild\b/i.test(word))).toEqual([]);
  });
});
