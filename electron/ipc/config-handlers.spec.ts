import { beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (event: unknown, ...args: unknown[]) => unknown;
const handlers = new Map<string, Handler>();
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) },
}));

import { IPC_CHANNELS } from '../../shared/ipc-api';
import { registerConfigHandlers } from './config-handlers';

interface FakeConfig {
  appearance: { theme: string; zoom: number };
  templates: { dir: string; promptsDir: string };
  keybindings: { capture: string };
  spellcheck: { enabled: boolean; language: string; personalWords: string[] };
}

let current: FakeConfig;
let invalidated = 0;
let announced = 0;

function config(): FakeConfig {
  return {
    appearance: { theme: 'dark', zoom: 1 },
    templates: { dir: 't', promptsDir: 'p' },
    keybindings: { capture: 'x' },
    spellcheck: { enabled: true, language: 'de', personalWords: [] },
  };
}

async function save(next: FakeConfig): Promise<void> {
  await handlers.get(IPC_CHANNELS.configChange)!({}, { fields: next });
}

beforeEach(() => {
  handlers.clear();
  invalidated = 0;
  announced = 0;
  current = config();
  registerConfigHandlers({
    appConfig: {
      get: () => current,
      change: ({ fields }: { fields: FakeConfig }) => (current = fields),
    },
    spellcheck: { invalidate: () => invalidated++ },
    fullVaultRefresh: () => announced++,
    syncMcpHttp: () => Promise.resolve(),
    syncMcpClients: () => undefined,
    agentPlugins: { allow: async () => undefined },
    syncVaultWatcher: () => Promise.resolve(),
    syncWindowIcon: () => undefined,
    captureHotkey: { sync: () => undefined, status: () => ({ chord: null }) },
    globalShortcuts: { sync: () => [] },
  } as never);
});

describe('config:change and the spellcheck dictionary (D-164)', () => {
  it('keeps the loaded dictionary when a non-spellcheck setting changed', async () => {
    const next = config();
    next.appearance.zoom = 1.2;
    await save(next);
    expect(invalidated).toBe(0);
  });

  it.each([
    ['the language', (c: FakeConfig) => (c.spellcheck.language = 'en')],
    ['the personal words', (c: FakeConfig) => c.spellcheck.personalWords.push('Drey')],
    ['the switch', (c: FakeConfig) => (c.spellcheck.enabled = false)],
  ])('drops it when %s changed', async (_name, change) => {
    const next = config();
    change(next);
    await save(next);
    expect(invalidated).toBe(1);
  });
});

describe('config:change and the templates folders', () => {
  it('announces a changed folder to the plugins and the window alike', async () => {
    const next = config();
    next.templates.dir = 'patterns';
    await save(next);
    expect(announced).toBe(1);
  });

  it('announces nothing when the folders stayed', async () => {
    await save(config());
    expect(announced).toBe(0);
  });
});
