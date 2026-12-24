import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOT_CLAIM_FILE, claimBoot, whyNotStart, type ClaimProbe } from './boot-claim';
import { writeToHome } from './home-writer';
import { SERVICE_LOCK_VERSION, writeServiceLock } from './service-lock';

/** A change from outside and a service that starts never have the settings file at the same time. */
let home: string;
const booting: ClaimProbe = { alive: (pid) => pid === 4242, startMs: async () => null };
const marker = (): string => path.join(home, BOOT_CLAIM_FILE);

beforeEach(() => (home = mkdtempSync(path.join(tmpdir(), 'drey-home-'))));
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe('writeToHome', () => {
  it('holds the claim while it writes and gives it back, also after a failure', async () => {
    const steps = { running: async () => false, stopped: async () => existsSync(marker()) };
    expect(await writeToHome(path.join(home, 'new'), { ...steps, stopped: async () => true })).toBe(true);
    expect(await writeToHome(home, steps)).toBe(true);
    await expect(writeToHome(home, { ...steps, stopped: () => Promise.reject(new Error('disk full')) })).rejects.toThrow('disk full');
    expect(existsSync(marker())).toBe(false);
  });

  it('writes nothing while a service boots that does not come up', async () => {
    writeFileSync(marker(), '4242');
    const stopped = vi.fn(async () => true);
    expect(await writeToHome(home, { running: async () => true, stopped }, { probe: booting, waitMs: 1, everyMs: 1 })).toBeNull();
    expect(stopped).not.toHaveBeenCalled();
  });
});

describe('a running service that does not answer', () => {
  const server = createServer((_request, response) => response.writeHead(asked() ? 200 : 503).end());
  let asked = (): boolean => false;
  const steps = () => ({ running: vi.fn(async () => 'given to it'), stopped: vi.fn(async () => 'written beside it') });

  beforeEach(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    await writeServiceLock(home, { version: SERVICE_LOCK_VERSION, pid: 4242, build: 'b', startedAt: '2026-12-22T10:00:00.000Z', home, vaultPath: 'V', port: (server.address() as AddressInfo).port, token: 't', components: {} });
  });
  afterEach(() => new Promise((resolve) => (server.closeAllConnections(), server.close(resolve))));

  it('is waited for and given the change', async () => {
    let looks = 0;
    asked = () => ++looks > 3;
    const { running, stopped } = steps();
    expect(await writeToHome(home, { running, stopped }, { probe: booting, everyMs: 1 })).toBe('given to it');
    expect(stopped).not.toHaveBeenCalled();
  });

  it('for good is said, and nothing is written beside it', async () => {
    asked = () => false;
    const { running, stopped } = steps();
    expect(await writeToHome(home, { running, stopped }, { probe: booting, waitMs: 1, everyMs: 1 })).toBeNull();
    expect(stopped).not.toHaveBeenCalled();
    expect(existsSync(marker())).toBe(false);
  });

  it('is none when its process is gone', async () => {
    asked = () => false;
    const { running, stopped } = steps();
    expect(await writeToHome(home, { running, stopped }, { probe: { alive: () => false, startMs: async () => null } })).toBe('written beside it');
  });
});

describe('a start that meets a change', () => {
  it('tries once more after its last look: the claim may be free since', async () => {
    writeFileSync(marker(), '4242');
    const probe: ClaimProbe = { ...booting, startMs: async () => (rmSync(marker()), null) };
    expect(await whyNotStart(home, probe, 0)).toBeNull();
  });

  it('waits for it instead of giving up', async () => {
    writeFileSync(marker(), '4242');
    const looked = vi.fn();
    const probe: ClaimProbe = { ...booting, startMs: async () => (looked(), null) };
    const start = whyNotStart(home, probe, 10_000);
    await vi.waitFor(() => expect(looked).toHaveBeenCalled());
    rmSync(marker());
    expect(await start).toBeNull();
  });

  it('leaves the home to another service that boots', async () => {
    writeFileSync(marker(), '4242');
    expect(await whyNotStart(home, booting, 0)).toBe('another Drey Service is starting in this home');
    expect(await claimBoot(home, booting)).toBe(false);
  });
});
