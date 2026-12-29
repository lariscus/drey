import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PLUGIN_API_VERSION, type MainPluginContext } from '../../shared/plugin-api';
import { ConversationTurns } from '../conversation';
import { PluginHost, type PluginHostDeps } from './plugin-host';

vi.mock('electron', () => ({ app: { getVersion: () => '1.0.0', getPath: () => '' }, webContents: { fromId: () => undefined } }));

/** Pia, and another plugin whose switch waits for the next start. */
let root: string;
let disabled: string[];
let saved: Set<() => void>;
let did: string[];
let turns: ConversationTurns;

const partOf = (id: string) => ({
  activate: (ctx: MainPluginContext) => {
    did.push(`${id} on`);
    ctx.ipc.handle('ask', () => `${id} answers`);
    ctx.conversations.registerResponder({ id, label: id, respond: (_turn: unknown, _sink: unknown, signal: AbortSignal) => new Promise((resolve) => signal.addEventListener('abort', () => (did.push(`${id} stopped`), resolve({ text: 'Half', cancelled: true })))) } as never);
  },
  deactivate: () => void did.push(`${id} off`),
});

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-live-switch-'));
  [disabled, saved, did, turns] = [[], new Set(), [], new ConversationTurns()];
  (globalThis as { switchParts?: unknown }).switchParts = { assistant: partOf('assistant'), tasks: partOf('tasks') };
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

async function started(): Promise<PluginHost> {
  for (const id of ['assistant', 'tasks']) {
    const dir = path.join(root, 'plugins', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ id, name: id, version: '1.0.0', apiVersion: PLUGIN_API_VERSION.major, main: 'main.cjs' }));
    fs.writeFileSync(path.join(dir, 'main.cjs'), `exports.default = globalThis.switchParts[${JSON.stringify(id)}];`);
  }
  const cleared = { clearPlugin: () => undefined, clearRoute: () => undefined };
  const host = new PluginHost({
    builtinRoot: path.join(root, 'plugins'), userRoot: path.join(root, 'user'), extraRoot: null, vaultManager: {}, managedVaults: cleared, documentRoutes: cleared,
    appConfig: { get: () => ({ plugins: { disabled, enabled: [] } }), onChange: (listener: () => void) => (saved.add(listener), () => saved.delete(listener)) },
    conversationTurns: turns, getMainWindow: () => null, pluginsFor: () => ({}), log: () => undefined,
  } as unknown as PluginHostDeps);
  await host.discoverAndActivate();
  await host.activationDone();
  return host;
}

async function save(host: PluginHost, off: string[]): Promise<void> {
  disabled = off;
  saved.forEach((listener) => listener());
  await Promise.resolve();
  await host.activationDone();
}

const statuses = (host: PluginHost): unknown => Object.fromEntries(host.listForRenderer().map(({ id, status }) => [id, status]));

it('takes Pia off and on while Drey runs; another plugin waits for the next start', async () => {
  const host = await started();
  await save(host, ['assistant', 'tasks']);
  expect([did, statuses(host)]).toEqual([['assistant on', 'tasks on', 'assistant off'], { assistant: 'disabled', tasks: 'active' }]);
  await expect(host.handleInvoke({ pluginId: 'assistant', method: 'ask', payload: null }, 1)).rejects.toThrow();
  await save(host, []);
  expect(statuses(host)).toEqual({ assistant: 'active', tasks: 'active' });
  expect(await host.handleInvoke({ pluginId: 'assistant', method: 'ask', payload: null }, 1)).toBe('assistant answers');
});

it('switches her on after a start without her', async () => {
  disabled = ['assistant'];
  const host = await started();
  expect(did).toEqual(['tasks on']);
  await save(host, []);
  expect(did).toEqual(['tasks on', 'assistant on']);
});

it('ends the answer she writes before she goes, and no other one', async () => {
  const host = await started();
  const turn = (turnId: string) => ({ turnId, conversation: { id: null }, text: 'Hi' }) as never;
  const hers = turns.runDesk('assistant', turn('a'), {} as never);
  void turns.runDesk('tasks', turn('b'), {} as never);
  await save(host, ['assistant']);
  expect(did.slice(2)).toEqual(['assistant stopped', 'assistant off']);
  expect(await hers).toMatchObject({ text: 'Half', cancelled: true });
  expect(turns.runningCount).toBe(1);
});
