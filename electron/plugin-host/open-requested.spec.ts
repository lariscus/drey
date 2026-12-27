import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLUGIN_API_VERSION, type MainPluginContext } from '../../shared/plugin-api';
import { PluginHost, type PluginHostDeps } from './plugin-host';

vi.mock('electron', () => ({ app: { getVersion: () => '1.0.0', getPath: () => '' }, webContents: { fromId: () => undefined } }));

type Activate = (ctx: MainPluginContext) => void | Promise<void>;

describe('a clicked notification of Drey Service', () => {
  const activates: Record<string, Activate> = {};
  let root: string;
  let log: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-open-requested-'));
    (globalThis as { openActivates?: unknown }).openActivates = activates;
    log = vi.fn();
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    for (const id of Object.keys(activates)) delete activates[id];
  });

  function hostOf(own: Record<string, Activate>): PluginHost {
    for (const [id, activate] of Object.entries(own)) {
      activates[id] = activate;
      const dir = path.join(root, 'plugins', id);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ id, name: id, version: '1.0.0', apiVersion: PLUGIN_API_VERSION.major, main: 'main.cjs' }));
      fs.writeFileSync(path.join(dir, 'main.cjs'), `exports.default = { activate: globalThis.openActivates[${JSON.stringify(id)}] };`);
    }
    return new PluginHost({
      dreyService: { register: () => ({ link: {}, end: () => undefined }) },
      builtinRoot: path.join(root, 'plugins'),
      userRoot: path.join(root, 'user'),
      extraRoot: null,
      appConfig: { get: () => ({ plugins: { disabled: [], enabled: [] } }) },
      vaultManager: {},
      managedVaults: { clearPlugin: () => undefined },
      documentRoutes: { clearPlugin: () => undefined },
      getMainWindow: () => null, pluginsFor: () => ({}),
      log,
    } as unknown as PluginHostDeps);
  }

  const withPart = (part: string, handler: (open: string) => void): Activate => (ctx) => {
    ctx.service.register({ id: part } as never);
    ctx.app.onOpenRequest(handler);
  };

  it('waits until the plugins have started and goes only to the one whose part gave it, once', async () => {
    let begun: () => void = () => undefined;
    let goOn: () => void = () => undefined;
    const begins = new Promise<void>((resolve) => (begun = resolve));
    const [mail, other] = [vi.fn(), vi.fn()];
    const host = hostOf({
      mail: async (ctx) => {
        await new Promise<void>((resolve) => ((goOn = resolve), begun()));
        await withPart('post', mail)(ctx);
      },
      // A plugin that is called like the part is not the part's.
      post: withPart('other', other),
    });
    const started = host.discoverAndActivate();
    const opened = host.openRequested({ part: 'post', open: 'T-1' });
    await begins;
    expect(mail).not.toHaveBeenCalled();
    goOn();
    await Promise.all([started, opened]);
    expect(mail.mock.calls).toEqual([['T-1']]);
    expect(other).not.toHaveBeenCalled();
  });

  it('is dropped without its word in the log when nobody takes it: no such part, no handler, a plugin that failed or ended', async () => {
    const late = vi.fn();
    const host = hostOf({
      older: (ctx) => void ctx.service.register({ id: 'old' } as never),
      broken: (ctx) => {
        void withPart('bad', late)(ctx);
        throw new Error('no');
      },
      fine: withPart('good', late),
    });
    await host.discoverAndActivate();
    for (const part of ['old', 'bad', 'nobody']) {
      await host.openRequested({ part, open: 'a secret title' });
    }
    await host.deactivateAll();
    await host.openRequested({ part: 'good', open: 'a secret title' });
    expect(late).not.toHaveBeenCalled();
    const lines = log.mock.calls.map(([line]) => String(line));
    expect(lines.filter((line) => line.startsWith('no plugin opens'))).toHaveLength(4);
    expect(lines.join('\n')).not.toContain('secret');
  });

  it('a handler that throws is logged and harms nobody', async () => {
    const host = hostOf({ mail: withPart('post', () => { throw new Error('boom'); }) });
    await host.discoverAndActivate();
    await host.openRequested({ part: 'post', open: 'x' });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('boom'), 'error');
  });
});
