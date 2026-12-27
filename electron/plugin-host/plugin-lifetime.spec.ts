import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLUGIN_API_VERSION, type MainPluginContext } from '../../shared/plugin-api';
import { i18n } from '../../shared/i18n';
import { GuideRegistry } from '../guides';
import { assistantVaultOptions, PluginHost, type PluginHostDeps } from './plugin-host';

vi.mock('electron', () => ({ app: { getVersion: () => '1.0.0', getPath: () => '' }, webContents: { fromId: () => undefined } }));

interface Part {
  activate(ctx: MainPluginContext): void | Promise<void>;
  deactivate?(): void | Promise<void>;
}

function signal(): { readonly done: Promise<void>; readonly set: () => void } {
  let set: () => void = () => undefined;
  const done = new Promise<void>((resolve) => (set = resolve));
  return { done, set: () => set() };
}

const never = (): Promise<void> => new Promise(() => undefined);

/** The start and the end of the main parts: neither waits for a plugin for ever. */
describe('the life of a main part', () => {
  const parts: Record<string, Part> = {};
  let root: string;
  let log: ReturnType<typeof vi.fn>;
  let clearPlugin: ReturnType<typeof vi.fn>;
  let marked: ReturnType<typeof vi.fn>;

  // Only the limits run on a clock of the spec: loading a part's file takes as long as it takes.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-plugin-life-'));
    (globalThis as { lifeParts?: unknown }).lifeParts = parts;
    log = vi.fn();
    clearPlugin = vi.fn();
    marked = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
    fs.rmSync(root, { recursive: true, force: true });
    for (const id of Object.keys(parts)) delete parts[id];
  });

  const hostOf = (own: Record<string, Part>, limits = { startMs: 50, endMs: 50 }, more: { readonly disabled?: readonly string[]; readonly guides?: GuideRegistry } = {}): PluginHost => {
    for (const [id, part] of Object.entries(own)) {
      parts[id] = part;
      const dir = path.join(root, 'plugins', id);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ id, name: id, version: '1.0.0', apiVersion: PLUGIN_API_VERSION.major, main: 'main.cjs' }));
      fs.writeFileSync(path.join(dir, 'main.cjs'), `exports.default = globalThis.lifeParts[${JSON.stringify(id)}];`);
    }
    return new PluginHost({
      builtinRoot: path.join(root, 'plugins'),
      userRoot: path.join(root, 'user'),
      extraRoot: null,
      appConfig: { get: () => ({ plugins: { disabled: more.disabled ?? [], enabled: [] } }) },
      vaultManager: {},
      managedVaults: { clearPlugin, mark: marked },
      documentRoutes: { clearPlugin, set: () => undefined, clearRoute: () => undefined },
      getMainWindow: () => null, pluginsFor: () => ({}),
      log,
      limits,
      ...(more.guides === undefined ? {} : { guides: more.guides }),
    } as unknown as PluginHostDeps);
  };
  const logged = (): string => log.mock.calls.map(([line]) => line as string).join('\n');

  it('goes on without a plugin whose start does not end, and shows it as failed', async () => {
    const after = vi.fn();
    const hanging = signal();
    const host = hostOf({ first: { activate: () => (hanging.set(), never()) }, second: { activate: after } });
    const started = host.discoverAndActivate();
    await hanging.done;
    await vi.advanceTimersByTimeAsync(50);
    await started;
    expect(host.listForRenderer().map(({ id, status, error }) => [id, status, error])).toEqual([
      ['first', 'failed', 'its start did not end within 0.05 seconds'],
      ['second', 'active', undefined],
    ]);
    expect(after).toHaveBeenCalledTimes(1);
    expect(host.allUp).toBe(false);
    expect(logged()).toContain('plugin "first" failed to activate');
  });

  it('is not all up while a plugin on the disk could not be read; one that is not there does not count', async () => {
    const host = hostOf({ first: { activate: () => undefined } });
    fs.mkdirSync(path.join(root, 'user', 'crew'), { recursive: true });
    await host.discoverAndActivate();
    expect(host.allUp).toBe(true);
    const damaged = hostOf({ first: { activate: () => undefined } });
    fs.writeFileSync(path.join(root, 'user', 'crew', 'plugin.json'), '{ "id": "cr');
    await damaged.discoverAndActivate();
    expect(damaged.allUp).toBe(false);
  });

  it('takes back what a start that ended too late has registered, before and after, and ends the plugin', async () => {
    let goOn: () => void = () => undefined;
    const hanging = signal();
    const ended = signal();
    const deactivate = vi.fn(() => ended.set());
    const saved = vi.fn();
    const host = hostOf({
      first: {
        activate: async (ctx) => {
          ctx.save.onNoteSaved(saved);
          await new Promise<void>((resolve) => ((goOn = resolve), hanging.set()));
          ctx.save.onNoteSaved(saved);
          ctx.vault.markManaged('v');
        },
        deactivate,
      },
    });
    const started = host.discoverAndActivate();
    await hanging.done;
    await vi.advanceTimersByTimeAsync(50);
    await started;
    expect(deactivate).not.toHaveBeenCalled();
    goOn();
    await ended.done;
    expect(deactivate).toHaveBeenCalledTimes(1);
    await host.emitNoteSaved({} as never);
    expect(saved).not.toHaveBeenCalled();
    expect(marked).not.toHaveBeenCalled();
    expect(host.listForRenderer()[0]?.status).toBe('failed');
    expect(logged()).toContain('ended its start too late');
  });

  it('answers under the name of a companion only while its plugin runs, chat notes and comments with it', async () => {
    const signs = (): string | undefined => assistantVaultOptions(undefined, 'off').suggest?.author;
    const host = hostOf({ first: { activate: (ctx) => ctx.i18n.setNames({ pia: 'Pia' }) } });
    await host.discoverAndActivate();
    expect([i18n.t('conversation.title'), signs()]).toEqual(['Pia', 'Pia']);
    await host.deactivateAll();
    expect([i18n.t('conversation.title'), signs()]).toEqual(['Assistant', 'Assistant']);
  });

  it('ends all plugins at the same time, waits for them, and not for ever', async () => {
    let finished = false;
    const host = hostOf({
      first: { activate: () => undefined, deactivate: never },
      second: { activate: () => undefined, deactivate: async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        finished = true;
      } },
    });
    await host.discoverAndActivate();
    const ended = host.deactivateAll();
    await vi.advanceTimersByTimeAsync(50);
    await ended;
    expect(finished).toBe(true);
    expect(logged()).toContain('not waited for any longer: first');
  });

  it('keeps what guards the files until the ends are over, and refuses the tools from the start of them', async () => {
    let atEnd: unknown;
    let hostRef: PluginHost | null = null;
    const host = hostOf({
      first: {
        activate: (ctx) => {
          ctx.vault.routeDocuments({} as never);
          ctx.companion.registerLayers({ readOnlyPaths: () => ['memory.md'] } as never);
        },
        deactivate: () => void (atEnd = { cleared: clearPlugin.mock.calls.length, held: hostRef?.companion.readOnlyPaths(), closing: hostRef?.closing }),
      },
    });
    hostRef = host;
    await host.discoverAndActivate();
    expect(host.closing).toBe(false);
    await host.deactivateAll();
    expect(atEnd).toEqual({ cleared: 0, held: ['memory.md'], closing: true });
    expect(clearPlugin).toHaveBeenCalled();
    expect(host.companion.readOnlyPaths()).toEqual([]);
  });

  it('ends a plugin it had given up too, and only once', async () => {
    let goOn: () => void = () => undefined;
    const hanging = signal();
    const deactivate = vi.fn();
    const host = hostOf({ first: { activate: () => new Promise<void>((resolve) => ((goOn = resolve), hanging.set())), deactivate } });
    const started = host.discoverAndActivate();
    await hanging.done;
    await vi.advanceTimersByTimeAsync(50);
    await started;
    await host.deactivateAll();
    expect(deactivate).toHaveBeenCalledTimes(1);
    goOn();
    await vi.advanceTimersByTimeAsync(0);
    expect(deactivate).toHaveBeenCalledTimes(1);
  });

  it('takes the registrations back before `deactivate` runs, as the window does', async () => {
    const saved = vi.fn();
    let hostRef: PluginHost | null = null;
    const host = hostOf({ first: { activate: (ctx) => void ctx.save.onNoteSaved(saved), deactivate: async () => void (await hostRef?.emitNoteSaved({} as never)) } });
    hostRef = host;
    await host.discoverAndActivate();
    expect(host.listForRenderer()[0]?.status).toBe('active');
    expect(host.allUp).toBe(true);
    await host.deactivateAll();
    expect(host.allUp).toBe(false);
    expect(saved).not.toHaveBeenCalled();
  });

  it('has the guide of a plugin only while it runs: not when it is switched off, failed at its start or has ended', async () => {
    const guides = new GuideRegistry(() => undefined);
    const offering = (id: string, then: () => void = () => undefined): Part => ({ activate: (ctx) => (ctx.guides.register({ id, when: 'for a spec', text: () => 'x' }), then()) });
    const fails = (): never => {
      throw new Error('no start');
    };
    const host = hostOf({ first: offering('one'), second: offering('two', fails), third: offering('three') }, undefined, { disabled: ['third'], guides });
    await host.discoverAndActivate();
    expect(host.listForRenderer().map(({ status }) => status)).toEqual(['active', 'failed', 'disabled']);
    expect(guides.list().map(({ id }) => id)).toEqual(['one']);
    await host.deactivateAll();
    expect(guides.list()).toEqual([]);
  });

  it('reads any guide for a tool loop a plugin runs itself, for the vaults it names, as the Assistant does (SDK 1.263)', async () => {
    const guides = new GuideRegistry(() => undefined);
    let ctx: Pick<MainPluginContext, 'guides'> | null = null;
    const host = hostOf(
      { first: { activate: (own) => void (ctx = own) }, second: { activate: (own) => void own.guides.register({ id: 'harbour', when: 'for a spec', text: ({ vaultIds, chapter }) => `${vaultIds.join()} ${chapter ?? '-'}` }) } },
      undefined,
      { guides },
    );
    await host.discoverAndActivate();
    const read = (argsJson: string): Promise<string> => ctx!.guides.read({ argsJson, vaultIds: ['v1'] });
    expect(await read('{"id":"harbour","chapter":"2"}')).toBe('v1 2');
    expect(await read('{"id":"unknown"}')).toBe('Error: there is no guide "unknown". The guides:\n- harbour: for a spec');
    await expect(ctx!.guides.read({ argsJson: '{"id":"harbour"}', vaultIds: [], signal: AbortSignal.abort() })).rejects.toThrow();
  });

  it('keeps nothing of a registration the plugin let go of itself', async () => {
    let stop: () => void = () => undefined;
    const late = vi.fn();
    const host = hostOf({
      first: {
        activate: (ctx) => {
          stop = ctx.save.onNoteSaved(late);
        },
      },
    });
    await host.discoverAndActivate();
    expect(host.listForRenderer()[0]?.status).toBe('active');
    stop();
    await host.emitNoteSaved({} as never);
    expect(late).not.toHaveBeenCalled();
  });
});
