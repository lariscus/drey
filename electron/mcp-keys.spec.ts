import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SecretCipher } from './config-secrets';

let userDataDir = '';
vi.mock('electron', () => ({ app: { getPath: () => userDataDir }, safeStorage: {} }));

import { AppConfigStore } from './app-config';
import { changeMcpKey, noteMcpKeyUse } from './mcp-keys';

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

const names = (store: AppConfigStore): string[] => store.get().mcp.keys.map(({ name }) => name);
const add = (store: AppConfigStore, ...programs: string[]): void => programs.forEach((name) => changeMcpKey(store, { op: 'add', name }));

describe("the keys of Drey's MCP server", () => {
  it('are made one per program, sealed on disk, and read again after a restart', () => {
    const store = open();
    add(store, ' Claude  Desktop ', 'Cursor');
    const { keys } = store.get().mcp;
    expect(names(store)).toEqual(['Claude Desktop', 'Cursor']);
    expect(new Set(keys.map(({ key }) => key)).size).toBe(2);
    for (const { key } of keys) {
      expect(Buffer.from(key, 'base64url')).toHaveLength(32);
      expect(text()).not.toContain(key);
    }
    expect(open().get().mcp.keys).toEqual(keys);
  });

  it('are replaced and removed one at a time', () => {
    const store = open();
    add(store, 'Claude Desktop', 'Cursor');
    const [claude, cursor] = store.get().mcp.keys;
    changeMcpKey(store, { op: 'renew', name: 'Claude Desktop' });
    expect(store.get().mcp.keys[0].key).not.toBe(claude.key);
    expect(store.get().mcp.keys[1]).toEqual(cursor);
    changeMcpKey(store, { op: 'remove', name: 'Claude Desktop' });
    expect(open().get().mcp.keys).toEqual([cursor]);
  });

  it('need a name of their own', () => {
    const store = open();
    add(store, 'Cursor');
    for (const name of ['', '  ', 'cursor ', 'x'.repeat(41)]) {
      expect(() => add(store, name)).toThrow();
    }
    expect(names(store)).toEqual(['Cursor']);
  });

  it('are not made where they cannot be stored encrypted, and never written in plain text', () => {
    fs.writeFileSync(file(), JSON.stringify({ mcp: { keys: [{ name: 'Cursor', key: 'typed-by-hand' }] } }));
    const store = open(false);
    expect(() => add(store, 'Claude Desktop')).toThrow('encrypted');
    changeMcpKey(store, { op: 'remove', name: 'nobody' });
    expect(text()).not.toContain('typed-by-hand');
    expect(open().get().mcp.keys).toEqual([{ name: 'Cursor', key: '', lastUsed: null }]);
  });

  it('remember the day of their last use with one write a day', () => {
    const store = open();
    add(store, 'Claude Desktop', 'Cursor');
    let writes = 0;
    store.onChange(() => writes++);
    for (const hour of [8, 9, 23]) {
      noteMcpKeyUse(store, 'Cursor', new Date(2026, 11, 24, hour));
    }
    expect(writes).toBe(1);
    noteMcpKeyUse(store, 'Cursor', new Date(2026, 11, 25));
    expect(open().get().mcp.keys.map(({ lastUsed }) => lastUsed)).toEqual([null, '2026-12-25']);
  });
});
