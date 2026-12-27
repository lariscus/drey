import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { dreyPorts } from './drey-ports';

let home = '';
beforeEach(() => void (home = mkdtempSync(path.join(tmpdir(), 'drey-ports-'))));
afterEach(() => rmSync(home, { recursive: true, force: true }));

it('knows the ports of the service, of each of its parts and of the door for programs', async () => {
  expect(await dreyPorts(home, [8123, null])).toEqual(new Set([8123]));
  const components = { gateway: { state: 'running', detail: null, port: 41002 }, runner: { state: 'sleeping', detail: null } };
  writeFileSync(path.join(home, 'service.lock'), JSON.stringify({ version: 1, pid: 1, build: 'b', startedAt: '2026-12-27T08:00:00Z', home, vaultPath: '', port: 41001, token: 't', components, partSessions: { tickets: { port: 41003, token: 't' } } }));
  expect(await dreyPorts(home, [8123])).toEqual(new Set([8123, 41001, 41002, 41003]));
});

it('says that it does not know them while the lock cannot be read', async () => {
  writeFileSync(path.join(home, 'service.lock'), '{"version":1,');
  expect(await dreyPorts(home, [8123])).toBeNull();
});
