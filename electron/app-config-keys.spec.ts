import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SecretCipher } from './config-secrets';

let userDataDir = '';

vi.mock('electron', () => ({ app: { getPath: () => userDataDir }, safeStorage: {} }));

import { AppConfigStore } from './app-config';

/** Seals with a changing part, as the OS does: the same key never gives the same text twice. */
let nonce = 0;
const cipher = (available = true): SecretCipher => ({
  isAvailable: () => available,
  encrypt: (plain) => Buffer.from(`sealed:${nonce++}:${plain}`, 'utf8'),
  decrypt: (sealed) => {
    const parts = /^sealed:\d+:(.*)$/.exec(Buffer.from(sealed).toString('utf8'));
    if (parts === null) {
      throw new Error('not ours');
    }
    return parts[1];
  },
});

const sealed = (plain: string): string => `enc:v1:${Buffer.from(cipher().encrypt(plain)).toString('base64')}`;
const FOREIGN = `enc:v1:${Buffer.from('sealed on another machine').toString('base64')}`;

const file = (): string => path.join(userDataDir, 'app-config.json');
const text = (): string => fs.readFileSync(file(), 'utf8');
const onDisk = (): { llm: Record<string, any>; tools: Record<string, any> } => JSON.parse(text());
const write = (content: object): void => fs.writeFileSync(file(), JSON.stringify(content));
const open = (available = true): AppConfigStore => new AppConfigStore(cipher(available));
const saveOther = (store: AppConfigStore): unknown => store.patch({ updates: { channel: 'stable', ownFolder: '', checkOnStartup: false, skippedVersion: null } });
const patchLlm = (store: AppConfigStore, llm: object) => store.patch({ llm: { ...store.get().llm, ...llm } }).llm;

beforeEach(() => {
  userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-config-keys-'));
});

afterEach(() => {
  fs.rmSync(userDataDir, { recursive: true, force: true });
});

describe('the single key of an older Drey moves to the provider and address it was set for', () => {
  const old = () => ({
    llm: { enabled: true, provider: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: sealed('key-a'), model: 'm', mayReadPrivate: true },
    tools: { webSearch: { enabled: true, provider: 'brave', apiKey: sealed('key-b') } },
  });

  it('at the first start, which writes it down; the next start changes nothing', () => {
    write(old());
    const first = open();
    const before = text();
    for (const store of [first, open()]) {
      expect(store.get().llm.apiKeys).toEqual({ 'anthropic https://api.anthropic.com': 'key-a' });
      expect(store.get().tools.webSearch.apiKeys).toEqual({ brave: 'key-b' });
      expect(store.get().llm.mayReadPrivate).toBe(true);
      expect(store.lostSecrets).toBeNull();
    }
    expect(text()).toBe(before);
  });

  it('and the old field is gone and stays gone', () => {
    write(old());
    saveOther(open());
    expect(onDisk().llm).not.toHaveProperty('apiKey');
    expect(onDisk().tools['webSearch']).not.toHaveProperty('apiKey');
    expect(Object.keys(onDisk().llm['apiKeys'])).toEqual(['anthropic https://api.anthropic.com']);
    expect(text()).not.toContain('key-a');
    const again = open();
    saveOther(again);
    expect(again.get().llm.apiKeys).toEqual({ 'anthropic https://api.anthropic.com': 'key-a' });
    expect(again.get().llm.mayReadPrivate).toBe(true);
  });

  it('of a provider this Drey does not know stays with that one, sealed, and reaches no other', () => {
    write({ llm: { provider: 'skynet', baseUrl: 'https://skynet.test', apiKey: 'key-s' } });
    const store = open();
    expect(store.get().llm.provider).toBe('lmstudio');
    expect(store.get().llm.apiKeys).toEqual({ 'skynet https://skynet.test': 'key-s' });
    expect(onDisk().llm['apiKeys']['skynet https://skynet.test']).toMatch(/^enc:v1:/);
  });

  it('without a provider in the file belongs to the default one; an empty one is none', () => {
    write({ llm: { apiKey: 'key-l' } });
    expect(open().get().llm.apiKeys).toEqual({ 'lmstudio http://localhost:1234/v1': 'key-l' });
    write({ llm: { provider: 'anthropic', apiKey: null }, tools: { webSearch: { apiKey: '' } } });
    expect(open().get().llm.apiKeys).toEqual({});
    expect(open().get().tools.webSearch.apiKeys).toEqual({});
  });

  it('entered in an older Drey after this one wrote the file is the newer one for its provider', () => {
    write({ llm: { provider: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: sealed('newer'), apiKeys: { anthropic: sealed('older'), openrouter: sealed('key-o') } } });
    expect(open().get().llm.apiKeys).toEqual({ 'anthropic https://api.anthropic.com': 'newer', 'openrouter https://openrouter.ai/api/v1': 'key-o' });
  });
});

describe('a provider key that cannot be decrypted', () => {
  const stored = () => ({ llm: { provider: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: FOREIGN, model: 'm' } });

  it('is empty in the app, is named, and stays in the file through every write', () => {
    write(stored());
    const store = open();
    expect(store.get().llm.apiKeys).toEqual({});
    expect(store.lostSecrets).toEqual({ labels: ['Model API key (Anthropic API)'], backupPath: null });
    saveOther(store);
    patchLlm(store, { provider: 'openrouter', apiKeys: { 'openrouter https://openrouter.ai/api/v1': 'key-o' } });
    expect(onDisk().llm['apiKeys']['anthropic https://api.anthropic.com']).toBe(FOREIGN);
    expect(open().get().llm.apiKeys).toEqual({ 'openrouter https://openrouter.ai/api/v1': 'key-o' });
    expect(fs.readdirSync(userDataDir)).toEqual(['app-config.json']);
  });

  it('comes back when the OS store does', () => {
    write({ llm: { provider: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: sealed('key-a') } });
    const locked = open(false);
    expect(locked.get().llm.apiKeys).toEqual({});
    saveOther(locked);
    expect(open().get().llm.apiKeys).toEqual({ 'anthropic https://api.anthropic.com': 'key-a' });
  });

  it('gives way to a new key for the same provider, and does not return when that one is cleared', () => {
    write(stored());
    const store = open();
    patchLlm(store, { apiKeys: { 'anthropic https://api.anthropic.com': 'key-new' } });
    expect(text()).not.toContain(FOREIGN);
    patchLlm(store, { apiKeys: {} });
    expect(onDisk().llm['apiKeys']).toEqual({});
    expect(open().lostSecrets).toBeNull();
  });
});

describe('May read private folders with a key per provider', () => {
  const trusted = (): AppConfigStore => {
    write({ llm: { provider: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: 'key-a', mayReadPrivate: true } });
    return open();
  };

  it('a key entered for a provider that is not selected neither turns it off nor on', () => {
    const store = trusted();
    expect(patchLlm(store, { apiKeys: { 'anthropic https://api.anthropic.com': 'key-a', 'openrouter https://openrouter.ai/api/v1': 'key-o' } }).mayReadPrivate).toBe(true);
    patchLlm(store, { mayReadPrivate: false });
    expect(patchLlm(store, { apiKeys: { 'anthropic https://api.anthropic.com': 'key-a', 'openrouter https://openrouter.ai/api/v1': 'key-2' } }).mayReadPrivate).toBe(false);
  });

  it('goes off with the switch, also to a provider whose key was entered before or in the same write, and stays off on the way back', () => {
    const store = trusted();
    const { apiKeys } = patchLlm(store, { apiKeys: { 'anthropic https://api.anthropic.com': 'key-a', 'openrouter https://openrouter.ai/api/v1': 'key-o' } });
    expect(patchLlm(store, { provider: 'openrouter' }).mayReadPrivate).toBe(false);
    expect(patchLlm(store, { provider: 'anthropic', apiKeys }).mayReadPrivate).toBe(false);
    expect(patchLlm(trusted(), { provider: 'openrouter', apiKeys }).mayReadPrivate).toBe(false);
  });

  it('goes off when the selected provider gets another key or loses it', () => {
    expect(patchLlm(trusted(), { apiKeys: { 'anthropic https://api.anthropic.com': 'key-2' } }).mayReadPrivate).toBe(false);
    expect(patchLlm(trusted(), { apiKeys: {} }).mayReadPrivate).toBe(false);
  });
});
