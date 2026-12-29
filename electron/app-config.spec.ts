import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SecretCipher } from './config-secrets';

let userDataDir = '';

vi.mock('electron', () => ({
  app: { getPath: () => userDataDir },
  safeStorage: {},
}));

import { AppConfigStore } from './app-config';

function fakeCipher(available = true): SecretCipher {
  return {
    isAvailable: () => available,
    encrypt: (plain) => Buffer.from(`sealed:${plain}`, 'utf8'),
    decrypt: (sealed) => {
      const text = Buffer.from(sealed).toString('utf8');
      if (!text.startsWith('sealed:')) {
        throw new Error('not ours');
      }
      return text.slice('sealed:'.length);
    },
  };
}

const configFile = (): string => path.join(userDataDir, 'app-config.json');
const readFile = (): string => fs.readFileSync(configFile(), 'utf8');

beforeEach(() => {
  userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-config-'));
});

afterEach(() => {
  fs.rmSync(userDataDir, { recursive: true, force: true });
});

describe('AppConfigStore secrets', () => {
  it('writes the key sealed and hands it out plain', () => {
    const store = new AppConfigStore(fakeCipher());
    const saved = store.set({ ...store.get(), llm: { ...store.get().llm, apiKeys: { 'lmstudio http://localhost:1234/v1': 'sk-123' } } });

    expect(saved.llm.apiKeys).toEqual({ 'lmstudio http://localhost:1234/v1': 'sk-123' });
    expect(readFile()).not.toContain('sk-123"');
    expect(JSON.parse(readFile()).llm.apiKeys['lmstudio http://localhost:1234/v1']).toMatch(/^enc:v1:/);
    expect(new AppConfigStore(fakeCipher()).get().llm.apiKeys).toEqual({ 'lmstudio http://localhost:1234/v1': 'sk-123' });
  });

  it('seals a plain key found in the file at startup', () => {
    fs.writeFileSync(configFile(), JSON.stringify({ llm: { apiKey: 'sk-old' } }));

    const store = new AppConfigStore(fakeCipher());

    expect(store.get().llm.apiKeys).toEqual({ 'lmstudio http://localhost:1234/v1': 'sk-old' });
    expect(store.lostSecrets).toBeNull();
    expect(JSON.parse(readFile()).llm.apiKeys['lmstudio http://localhost:1234/v1']).toMatch(/^enc:v1:/);
  });

  it('does not write at startup when the file holds no plain secret', () => {
    fs.writeFileSync(configFile(), '{"llm":{"model":"m"}}');
    new AppConfigStore(fakeCipher());
    expect(readFile()).toBe('{"llm":{"model":"m"}}');
  });

  it('keeps plain values when the OS offers no protection', () => {
    fs.writeFileSync(configFile(), JSON.stringify({ llm: { apiKey: 'sk-old' } }));
    const store = new AppConfigStore(fakeCipher(false));
    store.set(store.get());
    expect(JSON.parse(readFile()).llm.apiKeys).toEqual({ 'lmstudio http://localhost:1234/v1': 'sk-old' });
  });

  it('reports a tool-server value it cannot open, keeps a copy of the file and drops the value', () => {
    const foreign = `enc:v1:${Buffer.from('another machine').toString('base64')}`;
    fs.writeFileSync(configFile(), JSON.stringify({ llm: { model: 'm' }, tools: { servers: [{ id: 's', name: 'S', transport: { kind: 'stdio', command: 'c', env: { TOKEN: foreign } } }] } }));

    const store = new AppConfigStore(fakeCipher());

    expect(store.get().llm.model).toBe('m');
    expect(store.lostSecrets?.labels).toEqual(['MCP server "S": environment variable TOKEN']);
    const backupPath = store.lostSecrets?.backupPath ?? '';
    expect(path.basename(backupPath)).toMatch(/^app-config\.json\.undecryptable-\d{8}-\d{6}$/);
    expect(fs.readFileSync(backupPath, 'utf8')).toContain(foreign);

    // The value is safe in the copy, so the file drops it: no second report.
    expect(readFile()).not.toContain(foreign);
    expect(new AppConfigStore(fakeCipher()).lostSecrets).toBeNull();
  });
});

describe('two Dreys on the same data', () => {
  it('keep each other\'s settings, also beside one of the same section', () => {
    const [one, two] = [new AppConfigStore(fakeCipher()), new AppConfigStore(fakeCipher())];
    one.change({ fields: { appearance: { zoom: 1.25 }, llm: { apiKeys: { 'lmstudio http://localhost:1234/v1': 'sk-one' } } } });
    two.patch({ budgets: [{ key: '70ef48b31f60aee2', label: 'A', monthlyBudgetUsd: 25 }] });
    const theirs = two.change({ fields: { appearance: { accent: 'theme' }, llm: { model: 'chosen' } } });
    one.patch({ llm: { ...one.get().llm, maxOutputTokens: 4096 } });

    expect(theirs.appearance.zoom).toBe(1.25);
    expect(new AppConfigStore(fakeCipher()).get()).toMatchObject({
      appearance: { zoom: 1.25 },
      budgets: [{ monthlyBudgetUsd: 25 }],
      llm: { model: 'chosen', maxOutputTokens: 4096, apiKeys: { 'lmstudio http://localhost:1234/v1': 'sk-one' } },
    });
  });
});

describe('the name of the assistant', () => {
  it('is kept with every one it had, also when the window writes with an older list', () => {
    const store = new AppConfigStore(fakeCipher());
    for (const name of ['Fennek', '  Juno  ', 'Fennek', '']) {
      store.change({ fields: { assistant: { name } } });
    }
    expect(store.change({ fields: { assistant: { name: 'Mara', formerNames: [] } } }).assistant).toEqual({ name: 'Mara', formerNames: ['Juno', 'Fennek'], speaksUp: true });
    expect(new AppConfigStore(fakeCipher()).get().assistant).toEqual({ name: 'Mara', formerNames: ['Juno', 'Fennek'], speaksUp: true });
  });
});

describe('AppConfigStore settings of a newer Drey', () => {
  const stored = { canvas: { grid: 8 }, editor: { minimap: true }, llm: { model: 'm', mayAct: true } };

  it('survive every save of this one, and never reach the app', () => {
    fs.writeFileSync(configFile(), JSON.stringify(stored));
    const store = new AppConfigStore(fakeCipher());
    expect(store.get()).not.toHaveProperty('canvas');
    store.set({ ...store.get(), daily: { ...store.get().daily, dir: 'journal' } });
    store.patch({ updates: { channel: 'stable', ownFolder: '', checkOnStartup: false, skippedVersion: null } });
    expect(JSON.parse(readFile())).toMatchObject({ ...stored, daily: { dir: 'journal' }, updates: { checkOnStartup: false } });
  });

  it('that belong to a connection go with it', () => {
    fs.writeFileSync(configFile(), JSON.stringify(stored));
    const store = new AppConfigStore(fakeCipher());
    store.set({ ...store.get(), llm: { ...store.get().llm, apiKeys: { 'lmstudio http://localhost:1234/v1': 'sk-other' } } });
    expect(JSON.parse(readFile()).llm).not.toHaveProperty('mayAct');
    expect(JSON.parse(readFile()).canvas).toEqual({ grid: 8 });
  });
});

describe('AppConfigStore note folders of the active workspace (req-600)', () => {
  it('lays the workspace folders over the device settings without writing them', () => {
    const store = new AppConfigStore(fakeCipher());
    store.set({ ...store.get(), templates: { dir: 'mine/templates', promptsDir: 'mine/prompts' } });
    const seen: string[] = [];
    store.onChange((config) => seen.push(config.templates.dir));

    store.useNoteFolders({ templates: 'ws/templates', daily: 'journal' });

    expect(store.get().templates.dir).toBe('ws/templates');
    expect(store.get().templates.promptsDir).toBe('mine/prompts');
    expect(store.get().daily.dir).toBe('journal');
    expect(seen).toEqual(['ws/templates']);
    expect(JSON.parse(readFile()).templates.dir).toBe('mine/templates');
  });

  it('keeps the device value of an overlaid folder when the whole config comes back', () => {
    const store = new AppConfigStore(fakeCipher());
    store.set({ ...store.get(), daily: { ...store.get().daily, dir: 'device-daily' } });
    store.useNoteFolders({ daily: 'ws-daily' });

    const saved = store.set({ ...store.get(), templates: { dir: 'tpl', promptsDir: 'tpl/prompts' } });

    expect(saved.daily.dir).toBe('ws-daily');
    expect(JSON.parse(readFile()).daily.dir).toBe('device-daily');
    expect(JSON.parse(readFile()).templates.dir).toBe('tpl');
  });

  it('falls back to the device settings when the workspace names none', () => {
    const store = new AppConfigStore(fakeCipher());
    store.set({ ...store.get(), daily: { ...store.get().daily, dir: 'device-daily' } });
    store.useNoteFolders({ daily: 'ws-daily' });
    store.useNoteFolders({});

    expect(store.get().daily.dir).toBe('device-daily');
  });
});

describe('AppConfigStore: May read private folders (req-1007, follow-up 3)', () => {
  const trusted = (store: AppConfigStore): void => {
    store.set({ ...store.get(), llm: { ...store.get().llm, mayReadPrivate: true } });
  };
  const write = (store: AppConfigStore, llm: object): boolean => store.set({ ...store.get(), llm: { ...store.get().llm, ...llm } }).llm.mayReadPrivate;

  it('goes off when a write changes the provider, the base URL or the key without setting the flag — whichever writer sent it', () => {
    const store = new AppConfigStore(fakeCipher());
    trusted(store);
    expect(write(store, { model: 'other-model' })).toBe(true);
    expect(write(store, { baseUrl: store.get().llm.baseUrl })).toBe(true);
    expect(write(store, { apiKeys: { 'lmstudio http://localhost:1234/v1': 'sk-new' } })).toBe(false);
    trusted(store);
    expect(write(store, { baseUrl: 'https://models.example.com/v1' })).toBe(false);
    trusted(store);
    expect(write(store, { provider: 'anthropic' })).toBe(false);
    expect(new AppConfigStore(fakeCipher()).get().llm.mayReadPrivate).toBe(false);
  });

  it('stays on when only the spelling of the same address changed', () => {
    const store = new AppConfigStore(fakeCipher());
    store.set({ ...store.get(), llm: { ...store.get().llm, baseUrl: 'https://models.example.com/v1', mayReadPrivate: true } });
    expect(write(store, { baseUrl: 'https://Models.example.com:443/v1/' })).toBe(true);
    expect(write(store, { baseUrl: 'http://models.example.com/v1' })).toBe(false);
  });

  it('keeps the flag a write sets itself in the same write as a new connection', () => {
    const store = new AppConfigStore(fakeCipher());
    expect(write(store, { apiKeys: { 'lmstudio http://localhost:1234/v1': 'sk-new' }, mayReadPrivate: true })).toBe(true);
  });

  it('a main-side patch takes the same rule', () => {
    const store = new AppConfigStore(fakeCipher());
    trusted(store);
    expect(store.patch({ llm: { ...store.get().llm, apiKeys: { 'lmstudio http://localhost:1234/v1': 'sk-patched' } } }).llm.mayReadPrivate).toBe(false);
  });
});

describe('AppConfigStore.change', () => {
  it('puts the named fields onto what is stored now and tells the observers, the budgets untouched', () => {
    const store = new AppConfigStore(fakeCipher());
    const seen = vi.fn();
    store.onChange(seen);
    store.patch({ llm: { ...store.get().llm, model: 'new' } });
    const stored = store.change({ fields: { appearance: { zoom: 1.25 }, budgets: [] } });
    expect([stored.appearance.zoom, stored.llm.model]).toEqual([1.25, 'new']);
    expect(JSON.parse(readFile()).llm.model).toBe('new');
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it('turns the right to private folders off when the change moves the connection', () => {
    const store = new AppConfigStore(fakeCipher());
    store.change({ fields: { llm: { mayReadPrivate: true } } });
    expect(store.change({ fields: { llm: { model: 'm' } } }).llm.mayReadPrivate).toBe(true);
    expect(store.change({ fields: { llm: { provider: 'anthropic' } } }).llm.mayReadPrivate).toBe(false);
  });
});

describe('AppConfigStore first start', () => {
  const languageOn = (locale: string): string => new AppConfigStore(fakeCipher(), () => locale).get().spellcheck.language;

  it('starts spelling in the system language: German on a German system, else English', () => {
    expect([languageOn('de-AT'), languageOn('de'), languageOn('fr-FR'), languageOn('en-GB'), languageOn('')]).toEqual(['de', 'de', 'en', 'en', 'en']);
  });

  it('leaves the language of settings that exist', () => {
    fs.writeFileSync(configFile(), JSON.stringify({ spellcheck: { enabled: true } }));
    expect(languageOn('en-US')).toBe('de');
    fs.writeFileSync(configFile(), JSON.stringify({ spellcheck: { language: 'en' } }));
    expect(languageOn('de-DE')).toBe('en');
  });
});
