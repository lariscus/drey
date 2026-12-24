import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SecretCipher } from './config-secrets';

let userDataDir = '';

vi.mock('electron', () => ({ app: { getPath: () => userDataDir }, safeStorage: {} }));

import { connectionOf } from '../shared/config/provider-keys';
import type { LlmConfig } from '../shared/app-config';
import { AppConfigStore } from './app-config';

/** Invented keys. The cipher only marks a value, so that a spec sees whether it is sealed. */
const cipher: SecretCipher = {
  isAvailable: () => true,
  encrypt: (plain) => Buffer.from(`sealed:${plain}`, 'utf8'),
  decrypt: (sealed) => {
    const text = Buffer.from(sealed).toString('utf8');
    if (!text.startsWith('sealed:')) {
      throw new Error('not ours');
    }
    return text.slice('sealed:'.length);
  },
};
const sealed = (plain: string): string => `enc:v1:${Buffer.from(`sealed:${plain}`).toString('base64')}`;

const file = (): string => path.join(userDataDir, 'app-config.json');
const text = (): string => fs.readFileSync(file(), 'utf8');
const write = (content: object): void => fs.writeFileSync(file(), JSON.stringify(content));
const open = (): AppConfigStore => new AppConfigStore(cipher);
const keyOf = (store: AppConfigStore): string | null => connectionOf(store.get().llm).apiKey;
/** What Settings does: another provider or address, the stored keys stay as they are. */
const go = (store: AppConfigStore, llm: Partial<LlmConfig>): string | null => {
  store.patch({ llm: { ...store.get().llm, ...llm } });
  return keyOf(store);
};

const MINE = 'https://models.example.test/v1';
const OTHER = 'https://other.example.test/v1';

beforeEach(() => {
  userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-key-address-'));
});

afterEach(() => {
  fs.rmSync(userDataDir, { recursive: true, force: true });
});

describe('a stored key from before keys had an address', () => {
  it.each([
    ['one key for all providers', { apiKey: sealed('key-1') }],
    ['one key per provider', { apiKeys: { 'openai-compat': sealed('key-1') } }],
  ])('(%s) belongs to the address set at the first start: not to another one, and again on the way back', (_form, keys) => {
    write({ llm: { provider: 'openai-compat', baseUrl: MINE, model: 'm', mayReadPrivate: true, ...keys } });
    const store = open();
    expect(keyOf(store)).toBe('key-1');
    expect(store.get().llm.mayReadPrivate).toBe(true);
    expect(store.lostSecrets).toBeNull();
    expect(go(store, { baseUrl: OTHER })).toBeNull();
    expect(keyOf(open())).toBeNull();
    expect(go(open(), { baseUrl: MINE })).toBe('key-1');
    expect(text()).not.toContain('key-1');
  });

  it('is bound at that start already, so an address changed in the file afterwards does not get it', () => {
    write({ llm: { provider: 'openai-compat', baseUrl: MINE, apiKeys: { 'openai-compat': sealed('key-1') } } });
    open();
    const changed = JSON.parse(text());
    write({ ...changed, llm: { ...changed.llm, baseUrl: OTHER } });
    expect(keyOf(open())).toBeNull();
  });

  it('of a provider that is not selected belongs to the address Drey offers for it', () => {
    write({ llm: { provider: 'openai-compat', baseUrl: MINE, apiKeys: { 'openai-compat': sealed('key-1'), openrouter: sealed('key-r') } } });
    const store = open();
    expect(go(store, { provider: 'openrouter', baseUrl: OTHER })).toBeNull();
    expect(go(store, { provider: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1' })).toBe('key-r');
  });

  it('of an OpenAI-compatible server that is not selected has no known address: it is never sent, whatever is chosen or restarted', () => {
    write({ llm: { provider: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', apiKeys: { 'openai-compat': sealed('key-1') } } });
    expect(go(open(), { provider: 'openai-compat', baseUrl: 'http://localhost:1234/v1' })).toBeNull();
    const again = open();
    expect(keyOf(again)).toBeNull();
    expect(go(again, { baseUrl: MINE })).toBeNull();
    expect(Object.values(open().get().llm.apiKeys)).toEqual(['key-1']);
  });

  it('beside a command-line program belongs to the address that stands there', () => {
    write({ llm: { provider: 'claude-code', baseUrl: 'https://openrouter.ai/api/v1', apiKey: sealed('key-r') } });
    expect(go(open(), { provider: 'openrouter' })).toBe('key-r');
    write({ llm: { provider: 'claude-code', baseUrl: MINE, apiKey: sealed('key-1') } });
    expect(go(open(), { provider: 'openai-compat' })).toBe('key-1');
  });

  it('entered in an older Drey for a while is the newer one for its address, and the others are still there', () => {
    write({ llm: { provider: 'openai-compat', baseUrl: MINE, apiKey: sealed('key-1') } });
    go(open(), { baseUrl: OTHER });
    const now = JSON.parse(text());
    write({ ...now, llm: { ...now.llm, apiKeys: { ...now.llm.apiKeys, 'openai-compat': sealed('key-2') } } });
    const store = open();
    expect(keyOf(store)).toBe('key-2');
    expect(go(store, { baseUrl: MINE })).toBe('key-1');
  });

  it('that cannot be opened now stays sealed in the file under its address', () => {
    const foreign = `enc:v1:${Buffer.from('another machine').toString('base64')}`;
    write({ llm: { provider: 'openai-compat', baseUrl: MINE, apiKey: foreign } });
    const store = open();
    go(store, { baseUrl: OTHER });
    expect(keyOf(store)).toBeNull();
    expect(text()).toContain(foreign);
  });

  it('is not lost with a settings file that is damaged: the file is kept, and put back it works', () => {
    const whole = JSON.stringify({ llm: { provider: 'openai-compat', baseUrl: MINE, apiKey: sealed('key-1') } });
    fs.writeFileSync(file(), whole.slice(0, -1));
    const store = open();
    expect(keyOf(store)).toBeNull();
    go(store, { model: 'm' });
    const kept = fs.readdirSync(userDataDir).find((name) => name.includes('.corrupt-'))!;
    expect(fs.readFileSync(path.join(userDataDir, kept), 'utf8')).toBe(whole.slice(0, -1));
    fs.writeFileSync(file(), whole);
    expect(keyOf(open())).toBe('key-1');
  });

  it('is written under its address only when nothing else would be lost by it', () => {
    const foreign = `enc:v1:${Buffer.from('another machine').toString('base64')}`;
    write({
      llm: { provider: 'openai-compat', baseUrl: MINE, apiKey: sealed('key-1') },
      tools: { servers: [{ id: 's', name: 'S', transport: { kind: 'stdio', command: 'c', env: { TOKEN: foreign } } }] },
    });
    const before = text();
    vi.useFakeTimers({ now: new Date(2026, 0, 2, 3, 4, 5) });
    try {
      fs.mkdirSync(`${file()}.undecryptable-20260102-030405`); // the copy cannot be made: its name is taken
      const store = open();
      expect(store.lostSecrets?.backupPath).toBeNull();
      expect(keyOf(store)).toBe('key-1');
      expect(text()).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });
});
