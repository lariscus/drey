/* eslint-disable drey/module-barrel -- the spec stands in for the app's composition root: the host's call, the vault tools and the window's questions are the real ones */
import { EventEmitter } from 'node:events';
import type { BrowserWindow } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../shared/app-config';
import { DEFAULT_APP_CONFIG } from '../../shared/config/defaults';
import { activeLlm } from '../../shared/config/plugin-model';
import type { ToolSpec } from '../../shared/llm';
import { NO_LINKS } from '../../shared/no-links.fixture';
import type { AbilityAsk, MainChatOptions } from '../../shared/plugin-api';
import type { WebTabNeed } from '../../shared/plugin-api/web-tabs';
import { abilityHost, tool } from '../abilities/ability-double.spec-support';
import { ReadPoint } from '../access/read-point';
import { ToolApprovalBridge } from '../ipc/tool-approval-bridge';
import { LlmRouter, LlmTaskRegistry } from '../llm';
import { VaultTools, type VaultToolDeps } from '../mcp/vault-tools';
import { buildLlmContext } from '../plugin-host';
import { TabReleases } from '../web-tabs/tab-releases';
import { ModelSources, PluginModelClient } from './index';
import { MODEL, call, cancel, says, sourceOf } from './program-double.spec-support';

vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => '' } }));

/**
 * The trial of 2026-12-28 found it: a program gave up after 60 seconds, the card stayed, and a click five seconds later
 * deleted the note. Every question of Drey's that waits inside a call is here, against every way its call can end.
 */
class FakeWindow extends EventEmitter {
  readonly sent: { readonly channel: string; readonly payload: unknown }[] = [];
  readonly send = (channel: string, payload: unknown): void => void this.sent.push({ channel, payload });
  readonly isDestroyed = (): boolean => false;
}

const VAULT = { id: 'v1', name: 'Notes', path: 'E:/notes', exists: true, active: true };

function world() {
  const window = new FakeWindow();
  const approvals = new ToolApprovalBridge(() => ({ webContents: window }) as unknown as BrowserWindow);
  const notes: Record<string, string> = { 'pond.md': 'The pond.\n', 'diary/day.md': 'A secret.\n' };
  const config: { llm: AppConfig['llm'] } = { llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, mayReadPrivate: true, pluginModel: { source: 'demo', model: 'm', name: 'M 1 · Demo' } } };
  const appConfig = { get: () => ({ ...DEFAULT_APP_CONFIG, ...config }) };
  const vaultTools = new VaultTools({
    vault: {
      ...NO_LINKS,
      listVaults: () => [VAULT] as never,
      getActiveVaultId: () => 'v1',
      listFiles: async () => [],
      listMarkdownFiles: async () => Object.keys(notes),
      readFile: async (path: string) => (path in notes ? { content: notes[path]!, modifiedMs: 1 } : Promise.reject(new Error(`not found: ${path}`))),
      writeFile: async (path: string, content: string) => ((notes[path] = content), 2),
      deleteEntry: async (path: string) => (await slow.until, delete notes[path], { trashed: true }),
    } as unknown as VaultToolDeps['vault'],
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: appConfig.get,
    confirmWrite: async () => true,
    approve: ({ tool: name, args }, signal) => approvals.request({ source: 'vault', sourceName: 'Vault', tool: name, args, once: true } as never, signal),
    rename: (async () => undefined) as never,
    announce: () => undefined,
    announceRefresh: () => undefined,
  });
  /** What an agreed action waits for before it is done. */
  const slow: { until: Promise<void> } = { until: Promise.resolve() };
  const worldRuns: string[] = [];
  const abilities = abilityHost();
  Object.assign((abilities.host as unknown as { ports: object }).ports, { askWorld: (question: { readonly tool: string; readonly args: object }, signal: AbortSignal) => approvals.request({ source: 'plugin', sourceName: 'Demo', ...question } as never, signal) });
  abilities.register({ tools: [tool('forecast', { outside: 'world', run: async () => (await slow.until, worldRuns.push('asked'), 'Rain.') })] });
  const releases = new TabReleases(() => '');
  const needs: (WebTabNeed | null)[] = [];
  const opened: string[] = [];
  const web: ToolSpec = { name: 'web_tab', description: 'x', parameters: { type: 'object', properties: {} } };
  const toolbox = {
    specs: () => [web],
    runResult: async (_name: string, _args: string, { signal }: { readonly signal: AbortSignal }) => {
      const answer = await releases.ask({ tab: 't', site: 'https://bank.example' } as never, (need) => void needs.push(need), signal);
      return { text: answer === 'skip' ? 'skipped' : (opened.push('opened'), 'The page.') };
    },
  };
  const readPoint = new ReadPoint({ workspaces: () => [{ id: 'w1', name: 'W', active: true, pia: { default: 'open', folders: { 'main/diary': 'local' } }, sources: [{ name: 'main', kind: 'main', vaultId: 'v1', path: VAULT.path }] }] as never, repositories: {} as never, connection: () => activeLlm(config.llm) });
  const sources = new ModelSources(() => undefined);
  const vaultManager = { listVaults: () => [VAULT], listAllVaults: () => [VAULT], getActiveVaultId: () => 'v1', resolveVaultId: (id?: string) => id ?? 'v1' };
  const turnProject = { listVaults: () => [VAULT], activeVaultId: () => 'v1', workspaceId: () => 'w1' };
  const llm = buildLlmContext({ appConfig, llm: new LlmRouter(appConfig as never, new Map(), new PluginModelClient(appConfig, sources)), llmTasks: new LlmTaskRegistry(), vaultManager, vaultTools, assistantToolbox: toolbox, readPoint, abilities: abilities.host, turnProject, log: () => undefined } as never);
  const options: MainChatOptions = { taskId: 'answer', vaultTools: true, vaultToolsScope: ['v1'], externalTools: true, webTabs: { chat: 'c' } as never, abilities: { guidesRead: [], pointed: false, onAsk: (_ask: AbilityAsk) => undefined, onDone: () => undefined }, vaultToolsForeign: () => [], vaultToolsReadForeign: async () => undefined };
  /** The card on the screen, and his click on it, however late. */
  const card = (): { readonly press: () => void; readonly gone: () => boolean } | null => {
    const need = needs.find((one) => one !== null);
    if (need != null) {
      return { press: () => void releases.answer(need.id, 'this-tab' as never), gone: () => needs.at(-1) === null };
    }
    const asked = window.sent.find(({ channel }) => channel.endsWith('request'));
    const id = (asked?.payload as { id: number } | undefined)?.id;
    return id === undefined ? null : { press: () => approvals.resolveDecision(id, true), gone: () => window.sent.some(({ payload }) => payload === id) };
  };
  return { config, notes, slow, worldRuns, opened, sources, llm, options, card, ask: (more: Partial<MainChatOptions> = {}) => llm.chat([{ role: 'user', content: 'Do it.' }], { ...options, ...more }) };
}

type World = ReturnType<typeof world>;
const KINDS: readonly (readonly [string, string, object, (w: World) => boolean])[] = [
  ['a deletion', 'vault_delete', { path: 'pond.md' }, (w) => !('pond.md' in w.notes)],
  ['a call of a plugin to the outside', 'forecast', {}, (w) => w.worldRuns.length > 0],
  ['the release of a web page', 'web_tab', {}, (w) => w.opened.length > 0],
];

describe('a question to the owner inside a call of a program', () => {
  it.each(KINDS)('%s: his click does it, however long the program waited', async (_kind, name, args, happened) => {
    const w = world();
    w.sources.register('demo', sourceOf(async function* ({ tools }) { yield* says(await call(tools, name, args)); }));
    const answer = w.ask();
    await expect.poll(() => w.card()).not.toBeNull();
    expect(happened(w)).toBe(false);
    w.card()!.press();
    await answer;
    expect(happened(w)).toBe(true);
  });

  describe.each(KINDS)('%s', (_kind, name, args, happened) => {
    it.each([
      ['closes the connection', false],
      ['cancels the call and leaves the stream open', true],
    ])('goes when the program %s, and a late click does nothing', async (_way, cancels) => {
      const w = world();
      const giveUp = new AbortController();
      const gaveUp = new Promise<string>((resolve) => giveUp.signal.addEventListener('abort', () => resolve('I gave up.')));
      // The program goes on with other things; the answer runs until after the click.
      let click: () => void = () => undefined;
      const clicked = new Promise<void>((resolve) => (click = resolve));
      const source = sourceOf(async function* ({ tools }) {
        const waiting = call(tools, name, args, cancels ? undefined : giveUp.signal).catch(() => 'I gave up.');
        const heard = await Promise.race([waiting, gaveUp]);
        if (cancels) { await cancel(tools!); }
        await clicked; yield { kind: 'step' }; yield* says(heard); });
      w.sources.register('demo', source);
      const events: string[] = [];
      const answer = w.ask({ onToolEvent: ({ phase }) => void events.push(phase) });
      await expect.poll(() => w.card()).not.toBeNull();
      const card = w.card()!;
      giveUp.abort();
      await expect.poll(() => card.gone()).toBe(true);
      card.press();
      click();
      expect(await answer).toMatchObject({ text: 'I gave up.', toolTrace: [{}, { content: expect.stringContaining('given up') }] });
      expect(events).toEqual(['start', 'end']);
      expect(happened(w)).toBe(false);
    });

    it.each([
      ['he presses Stop', (w: World) => void w.llm.cancelTask('answer')],
      ['the plugin goes', (_w: World, off: () => void) => off()],
    ])('goes when %s, and a late click does nothing', async (_end, end) => {
      const w = world();
      const off = w.sources.register('demo', sourceOf(async function* ({ tools }) { yield* says(await call(tools, name, args)); }));
      const answer = w.ask().catch(() => 'ended');
      await expect.poll(() => w.card()).not.toBeNull();
      const card = w.card()!;
      end(w, off);
      expect(await answer).toBe('ended');
      await expect.poll(() => card.gone()).toBe(true);
      card.press();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(happened(w)).toBe(false);
    });
  });

  describe.each([
    ['a deletion', 'vault_delete', { path: 'pond.md' }, 'recycle bin', (w: World) => !('pond.md' in w.notes)],
    ['a call of a plugin', 'forecast', {}, 'Rain.', (w: World) => w.worldRuns.length > 0],
  ])('%s he agreed to and that runs already', (_kind, name, args, said, happened) => {
    const begun = async (after: (w: World, waiting: Promise<string>, giveUp: AbortController) => Promise<void>) => {
      const w = world();
      let finish: () => void = () => undefined;
      w.slow.until = new Promise((resolve) => (finish = resolve));
      const giveUp = new AbortController();
      let pressed: () => void = () => undefined;
      const agreed = new Promise<void>((resolve) => (pressed = resolve));
      w.sources.register('demo', sourceOf(async function* ({ tools }) {
        const waiting = call(tools, name, args, giveUp.signal).catch(() => '');
        await agreed;
        await after(w, waiting, giveUp);
        yield* says('Over.');
      }));
      const steps: (boolean | undefined)[] = [];
      const answer = w.ask({ onToolEvent: (event) => void (event.phase === 'end' && steps.push(event.ok)) });
      let over = false;
      void answer.then(() => (over = true), () => (over = true));
      await expect.poll(() => w.card()).not.toBeNull();
      w.card()!.press();
      await new Promise((resolve) => setTimeout(resolve, 20));
      pressed();
      await new Promise((resolve) => setTimeout(resolve, 60));
      return { w, finish, answer, steps, over: () => over };
    };

    it.each([
      ['the program gives the call up', async (_w: World, waiting: Promise<string>, giveUp: AbortController) => (giveUp.abort(), void (await waiting))],
      ['the answer ends', async () => undefined],
    ])('is waited for when %s, and stands in the chat as it was', async (_end, after) => {
      const { w, finish, answer, steps, over } = await begun(after);
      expect([over(), happened(w), steps]).toEqual([false, false, []]);
      finish();
      expect(await answer).toMatchObject({ text: 'Over.', toolTrace: [{}, { content: expect.stringContaining(said) }] });
      expect([happened(w), steps]).toEqual([true, [true]]);
    });
  });

  it('his Stop ends the wait for a plugin that never comes back', async () => {
    const w = world();
    w.slow.until = new Promise(() => undefined);
    const giveUp = new AbortController();
    w.sources.register('demo', sourceOf(async function* ({ tools }) { await call(tools, 'forecast', {}, giveUp.signal).catch(() => ''); yield* says('Over.'); }));
    const answer = w.ask().catch((error: unknown) => (error as Error).name);
    await expect.poll(() => w.card()).not.toBeNull();
    w.card()!.press();
    await new Promise((resolve) => setTimeout(resolve, 20));
    giveUp.abort();
    await new Promise((resolve) => setTimeout(resolve, 40));
    w.llm.cancelTask('answer');
    expect(await answer).toBe('AbortError');
  });

  it('a call that waits behind another and is given up never asks at all', async () => {
    const w = world();
    const giveUp = new AbortController();
    w.sources.register('demo', sourceOf(async function* ({ tools }) {
      const second = new Promise((resolve) => setTimeout(resolve, 30)).then(() => call(tools, 'forecast', {}, giveUp.signal).catch(() => ''));
      await Promise.all([call(tools, 'vault_delete', { path: 'pond.md' }), second]);
      yield* says('x');
    }));
    const answer = w.ask();
    await expect.poll(() => w.card()).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 80));
    giveUp.abort();
    await new Promise((resolve) => setTimeout(resolve, 30));
    w.card()!.press();
    await answer;
    expect([w.notes['pond.md'], w.worldRuns]).toEqual([undefined, []]);
  });
});

describe('what a model of a plugin may read', () => {
  const read = async (w: World): Promise<string> => {
    w.sources.register('demo', sourceOf(async function* ({ tools }) { yield* says(await call(tools, 'vault_read', { path: 'diary/day.md' })); }));
    return (await w.ask()).text;
  };

  it('is judged by its own switch, not by that of the provider', async () => {
    expect(await read(world())).not.toContain('A secret.');
    const allowed = world();
    allowed.config.llm = { ...allowed.config.llm, mayReadPrivate: false, privateSources: ['demo'] };
    expect(await read(allowed)).toContain('A secret.');
  });

  it('nothing more goes out once he takes the switch back, or picks another model, while it answers', async () => {
    for (const change of [{ privateSources: [] }, { pluginModel: null }]) {
      const w = world();
      w.config.llm = { ...w.config.llm, privateSources: ['demo'] };
      const heard: string[] = [];
      w.sources.register('demo', sourceOf(async function* ({ tools }) {
        w.config.llm = { ...w.config.llm, ...change };
        heard.push(await call(tools, 'vault_read', { path: 'diary/day.md' }).catch(() => 'nothing'));
        yield* says('x');
      }));
      await expect(w.ask()).rejects.toThrow();
      await expect.poll(() => heard).toEqual(['nothing']);
    }
  });

  it('a source without a model for this choice is an error, never the provider', async () => {
    await expect(world().ask()).rejects.toThrow('M 1 · Demo');
    expect(MODEL.unavailable).toBeUndefined();
  });
});
