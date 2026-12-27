import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_CONFIG } from '../../shared/config/defaults';
import { PLUGIN_API_VERSION, type MainPluginContext } from '../../shared/plugin-api';
import type { TabRelease } from '../../shared/plugin-api/web-tabs';
import { TabReleases } from '../web-tabs/tab-releases';
import { WebTabs } from '../web-tabs/web-tabs';
import { callTools, type ChatOptions, type ToolDeps } from './call-tools';
import { PluginHost, type PluginHostDeps } from './plugin-host';

vi.mock('electron', () => ({ app: { getVersion: () => '1.0.0', getPath: () => '' }, webContents: { fromId: () => undefined } }));

/** ADR-0193: a release of a tab lives as long as its chat, and only the Assistant hands on what he pressed on its card. */
const CHAT = 'chats/a.md';
let releases: TabReleases;
let webTabs: WebTabs;
let given: TabRelease;
let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-release-'));
  releases = new TabReleases();
  webTabs = new WebTabs(vi.fn(), vi.fn(), releases);
  given = releases.give({ chat: CHAT, tab: '1', site: 'https://ferries.example', app: false, everyTab: false });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function hostWith(ids: readonly string[], activate: (id: string, ctx: MainPluginContext) => void): PluginHost {
  (globalThis as { releaseParts?: unknown }).releaseParts = activate;
  for (const id of ids) {
    const dir = path.join(root, 'plugins', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ id, name: id, version: '1.0.0', apiVersion: PLUGIN_API_VERSION.major, main: 'main.cjs' }));
    fs.writeFileSync(path.join(dir, 'main.cjs'), `exports.default = { activate: (ctx) => globalThis.releaseParts(${JSON.stringify(id)}, ctx) };`);
  }
  return new PluginHost({
    builtinRoot: path.join(root, 'plugins'), userRoot: path.join(root, 'user'), extraRoot: null, vaultManager: {}, webTabs, getMainWindow: () => null, pluginsFor: () => ({}), log: () => undefined,
    appConfig: { get: () => ({ plugins: { disabled: [], enabled: [] } }) }, managedVaults: { clearPlugin: () => undefined, mark: () => undefined }, documentRoutes: { clearPlugin: () => undefined, set: () => undefined, clearRoute: () => undefined },
  } as unknown as PluginHostDeps);
}

describe('a release ends with its chat', () => {
  it.each([
    ['deleted', { kind: 'delete', path: CHAT }],
    ['renamed', { kind: 'rename', path: 'chats/b.md', from: { vaultId: 'v', path: CHAT } }],
    ['moved with its folder', { kind: 'rename', path: 'old/chats', from: { vaultId: 'v', path: 'chats' } }],
  ] as const)('that is %s', (_name, event) => {
    const host = hostWith([], () => undefined);
    host.emitVaultChange({ kind: 'write', path: CHAT, vaultId: 'v' });
    host.emitVaultChange({ kind: 'delete', path: 'chats/other.md', vaultId: 'v' });
    expect(given.over.aborted).toBe(false);
    host.emitVaultChange({ vaultId: 'v', ...event });
    expect(given.over.aborted).toBe(true);
  });

  it('that he stops while it answers, whatever it does then', () => {
    const deps = { appConfig: { get: () => DEFAULT_APP_CONFIG }, vaultManager: { listVaults: () => [], getActiveVaultId: () => null }, readPoint: { access: () => undefined }, webTabs } as unknown as ToolDeps;
    const start = (chat: string, signal: AbortSignal) => callTools(deps, { webTabs: { chat, page: () => undefined, typed: () => [] } } as ChatOptions, { signal, companion: { readOnlyPaths: () => [] }, reader: { readsPrivate: true } });
    const [other, his] = [new AbortController(), new AbortController()];
    start('chats/b.md', other.signal);
    start(CHAT, his.signal);
    other.abort();
    expect(given.over.aborted).toBe(false);
    his.abort();
    expect(given.over.aborted).toBe(true);
  });
});

describe('what he pressed on the card', () => {
  it('is heard from the Assistant and from no other plugin', async () => {
    let need = '';
    const asked = releases.ask({ title: 'My trip', reason: 'x' }, (one) => void (need = one?.id ?? need), new AbortController().signal);
    const said: [string, boolean][] = [];
    const answers = new Map<string, () => void>();
    const host = hostWith(['assistant', 'stranger'], (id, ctx) => void answers.set(id, () => said.push([id, ctx.webTabs.answer(need, 'continue')])));
    await host.discoverAndActivate();
    answers.get('stranger')!();
    answers.get('assistant')!();
    expect(said).toEqual([['stranger', false], ['assistant', true]]);
    expect(await asked).toBe('continue');
  });
});
