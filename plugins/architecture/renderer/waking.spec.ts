// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { DreyPluginApi, PluginCommand, ViewSpec } from '../../../shared/plugin-api/renderer';
import { fakePluginApi, type FakePluginHost } from '../../../test-support/plugin-host/plugin-api';
import plugin from './index';

/** Asleep the plugin shows nothing and asks its main side for nothing: a view that is there anyway, or a process, would go unnoticed. */

let host: FakePluginHost;
let asked: string[];
let views: string[];
let commands: Map<string, PluginCommand>;
let answers: Record<string, unknown>;

beforeEach(() => {
  [asked, views, commands] = [[], [], new Map()];
  answers = { projects: [], take: { project: { root: 'C:/p', name: 'p', folders: [] } }, look: { title: 'A change', picture: { middle: [], left: [], right: [], links: [], rest: [], noRoom: [] } } };
  const given = {
    backend: { invoke: async (method: string) => (asked.push(method), answers[method] ?? null) },
    commands: { register: (command: PluginCommand) => (commands.set(command.id, command), () => undefined) },
    ui: {
      registerSettingsPage: () => () => undefined,
      onActiveViewChange: () => () => undefined,
      activeViewId: () => 'notes',
      switchView: () => undefined,
      registerView: ({ id }: ViewSpec) => (views.push(id), { setBadge: () => undefined, dispose: () => void views.splice(views.indexOf(id), 1) }),
    },
  } as unknown as Parameters<typeof fakePluginApi>[0];
  host = fakePluginApi(given);
});

async function start(): Promise<DreyPluginApi> {
  await plugin.activate(host.api);
  await Promise.resolve();
  await Promise.resolve();
  return host.api;
}
const show = (payload: object): Promise<string | null> => new Promise((answer) => commands.get('architecture.showChange')!.run({ ...payload, answer }));

describe('the sleeping plugin', () => {
  it('has no view and asks for nothing until its setting is on', async () => {
    await start();
    expect([views, asked]).toEqual([[], []]);
    expect(commands.get('architecture.showChange')!.hidden).toBe(true);
  });

  it('has its view with the setting on, and still asks for nothing before it is opened', async () => {
    host.settings.set('show', true);
    await start();
    expect([views, asked]).toEqual([['architecture'], []]);
  });

  it('wakes for a change, and stays asleep for one it refuses', async () => {
    await start();
    answers['take'] = { refused: 'form' };
    await expect(show({ text: 'x' })).resolves.toBe('The text does not keep the form of a planned change.');
    expect(views).toEqual([]);
    answers['take'] = { project: { root: 'C:/p', name: 'p', folders: [] } };
    await expect(show({ text: 'x' })).resolves.toBeNull();
    expect(views).toEqual(['architecture']);
  });
});
