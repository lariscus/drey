import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SecretCipher } from '../config-secrets';

let userDataDir = '';
vi.mock('electron', () => ({ app: { getPath: () => userDataDir }, safeStorage: {}, ipcMain: { handle: () => undefined } }));

import { AppConfigStore } from '../app-config';
import { changeMcpKey } from './mcp-handlers';

const cipher = (available = true): SecretCipher => ({
  isAvailable: () => available,
  encrypt: (plain) => Buffer.from([...plain].reverse().join('')),
  decrypt: (sealed) => [...Buffer.from(sealed).toString()].reverse().join(''),
});
const open = (available = true): AppConfigStore => new AppConfigStore(cipher(available));
const file = (): string => path.join(userDataDir, 'app-config.json');
const text = (): string => fs.readFileSync(file(), 'utf8');

beforeEach(() => {
  userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-mcp-key-'));
});
afterEach(() => {
  fs.rmSync(userDataDir, { recursive: true, force: true });
});

describe("the key of Drey's MCP server", () => {
  it('is made at the first tick, sealed on disk, and stays through off, on and a restart', () => {
    const store = open();
    expect(store.get().mcp).toMatchObject({ askKey: false, key: '' });
    changeMcpKey(store, 'ask');
    const { key } = store.get().mcp;
    expect(Buffer.from(key, 'base64url')).toHaveLength(32);
    expect(text()).not.toContain(key);
    expect(JSON.parse(text()).mcp.key).toMatch(/^enc:v1:/);
    changeMcpKey(store, 'stop');
    expect(store.get().mcp).toMatchObject({ askKey: false, key });
    changeMcpKey(store, 'ask');
    expect(open().get().mcp).toMatchObject({ askKey: true, key });
  });

  it('is replaced by a new one', () => {
    const store = open();
    changeMcpKey(store, 'ask');
    const old = store.get().mcp.key;
    changeMcpKey(store, 'new');
    expect(store.get().mcp.key).not.toBe(old);
    expect(open().get().mcp.key).toBe(store.get().mcp.key);
  });

  it('is not made where it cannot be stored encrypted', () => {
    const store = open(false);
    expect(() => changeMcpKey(store, 'ask')).toThrow('encrypted');
    expect(store.get().mcp).toMatchObject({ askKey: false, key: '' });
  });

  it('never reaches the file in plain text, and stays asked for when it is lost', () => {
    fs.writeFileSync(file(), JSON.stringify({ mcp: { askKey: true, key: 'typed-by-hand' } }));
    const store = open(false);
    store.patch({ updates: { ...store.get().updates, checkOnStartup: false } });
    expect(text()).not.toContain('typed-by-hand');
    expect(open().get().mcp).toMatchObject({ askKey: true, key: '' });
  });
});
