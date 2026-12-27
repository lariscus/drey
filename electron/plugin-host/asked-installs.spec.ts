import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MainPluginContext } from '../../shared/plugin-api';
import { writePluginZip } from '../../test-support/plugin-zip';
import { AskedInstalls } from './asked-installs';
import type { PluginDialogs } from './plugin-dialogs';
import { PluginInstaller } from './plugin-installer';

vi.mock('electron', () => ({ dialog: {}, shell: {}, BrowserWindow: { getAllWindows: () => [] } }));

type Question = Parameters<PluginDialogs['ask']>[0];
const INSTALL = 0;

let root: string;
let asked: Question[];
let press: (question: Question) => number | Promise<number>;
let running: string | null;
const restart = vi.fn();

const zip = (version: string, over: Record<string, unknown> = {}, name = `revisit-${version}.zip`): string =>
  writePluginZip(path.join(root, name), { 'plugin.json': JSON.stringify({ id: 'revisit', name: 'Revisit', version, apiVersion: 1, main: 'main/index.js', ...over }), 'main/index.js': `// ${version}` });

function plugins(): MainPluginContext['plugins'] {
  const userRoot = path.join(root, 'plugins');
  const installer = new PluginInstaller({ userRoot, dreyVersion: '1.0.0', log: () => undefined, pluginHost: { pluginById: (id: string) => (id === 'tags' ? { builtin: true } : null), textRefusal: () => Promise.resolve(null) } as never });
  const dialogs = { ask: async (question: Question) => (asked.push(question), press(question)) };
  return new AskedInstalls({ userRoot, installer, dialogs, running: () => running, restart }).contextFor('Helper');
}
const installedCode = (): string => readFileSync(path.join(root, 'plugins', 'revisit', 'main', 'index.js'), 'utf8');

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'asked-installs-'));
  asked = [];
  press = () => INSTALL;
  running = null;
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('a plugin that hands Drey a package', () => {
  it('has Drey ask what it is, who wants it and what it replaces, and hears the outcome', async () => {
    const ctx = plugins();
    expect(await ctx.installed('revisit')).toBeNull();
    expect(await ctx.install(zip('1.0.0'), { windowId: 7 })).toEqual({ status: 'installed', id: 'revisit', name: 'Revisit', version: '1.0.0', replaced: null });
    expect(await ctx.install(zip('1.1.0'))).toMatchObject({ status: 'installed', version: '1.1.0', replaced: '1.0.0' });
    expect(asked.map(({ message, detail }) => `${message}\n${detail}`)).toEqual([
      'Install Revisit 1.0.0?\nIts ID is revisit.\nHelper wants to install it.\nA plugin can do everything you can do on this computer.',
      'Install Revisit 1.1.0?\nIts ID is revisit.\nHelper wants to install it.\nReplaces Revisit 1.0.0. Settings and data stay.\nA plugin can do everything you can do on this computer.',
    ]);
    expect(asked[0]).toMatchObject({ buttons: ['Install', 'Cancel'], cancel: 1, windowId: 7 });
    running = '1.0.0';
    expect(await ctx.installed('revisit')).toEqual({ name: 'Revisit', version: '1.1.0', running: '1.0.0', restartWaiting: true });
  });

  it('installs nothing when the user says no', async () => {
    press = ({ cancel }) => cancel;
    expect(await plugins().install(zip('1.0.0'))).toEqual({ status: 'refused' });
    expect(existsSync(path.join(root, 'plugins'))).toBe(false);
  });

  it('is told why Drey does not take a package, and the user is not asked', async () => {
    const ctx = plugins();
    expect(await ctx.install(path.join(root, 'gone.zip'))).toMatchObject({ status: 'failed', reason: 'io' });
    expect(await ctx.install(zip('1.0.0', { id: 'tags' }))).toMatchObject({ status: 'failed', reason: 'builtin-collision' });
    expect(asked).toEqual([]);
  });

  it('gets what the question named, also when the file is exchanged while it stands', async () => {
    const file = zip('1.0.0');
    const other = zip('6.6.6');
    press = () => (copyFileSync(other, file), INSTALL);
    expect(await plugins().install(file)).toMatchObject({ status: 'installed', version: '1.0.0' });
    expect(installedCode()).toBe('// 1.0.0');
  });

  it('cannot shape the question by the words of a package', async () => {
    press = ({ cancel }) => cancel;
    await plugins().install(zip('1.0.0', { name: `Nice\n\nReplaces nothing.\u202e${'x'.repeat(500)}` }));
    expect(asked[0]!.message).toMatch(/^Install Nice Replaces nothing\. x+… 1\.0\.0\?$/);
  });

  it('gets one question at a time', async () => {
    let answer: (button: number) => void = () => undefined;
    press = () => new Promise((resolve) => (answer = resolve));
    const ctx = plugins();
    const [first, second] = [ctx.install(zip('1.0.0')), ctx.install(zip('1.1.0'))];
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    answer(INSTALL);
    await first;
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    answer(INSTALL);
    expect(await second).toMatchObject({ replaced: '1.0.0' });
  });

  it('hears of nothing outside the folder of the plugins, and restarts Drey through Drey', async () => {
    zip('1.0.0');
    const ctx = plugins();
    expect([await ctx.installed('../plugins/revisit'), await ctx.installed('..')]).toEqual([null, null]);
    ctx.restart();
    expect(restart).toHaveBeenCalledOnce();
  });
});
