import { promises as fsp } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LockWriter } from './lock-writer';
import { readServiceLock, serviceLockPath, type ServiceLock } from './service-lock';

const lockOf = (port: number): ServiceLock => ({
  version: 1,
  pid: 100,
  build: 'b',
  startedAt: '2026-11-17T00:00:00.000Z',
  home: 'H',
  vaultPath: 'V',
  port,
  token: 'tok',
  components: {
    engine: { state: 'running', detail: 'V', port: 4100 },
    runner: { state: 'sleeping', detail: 'wakes on demand' },
    gateway: { state: 'stopped', detail: 'remote access is off' },
    mcp: { state: 'running', detail: '127.0.0.1:4711 · 0 workers', port: 4711 },
  },
});

describe('LockWriter (D-88)', () => {
  let home = '';
  let errors: string[] = [];

  beforeEach(async () => {
    home = await fsp.mkdtemp(path.join(os.tmpdir(), 'drey-lock-writer-'));
    errors = [];
  });

  afterEach(async () => {
    await fsp.rm(home, { recursive: true, force: true });
  });

  it('overlapping writes land in call order — the newest record is the one on disk, no temp file stays', async () => {
    const writer = new LockWriter(home, (m) => errors.push(m));
    await Promise.all(Array.from({ length: 30 }, (_, i) => writer.write(lockOf(1000 + i))));
    expect((await readServiceLock(home))?.port).toBe(1029);
    expect(await fsp.readdir(home)).toEqual(['service.lock']);
    expect(errors).toEqual([]);
  });

  it.skipIf(process.platform !== 'win32')('a write Windows refuses (a reader holds the lock open) is written again by the next call with the same record', async () => {
    const writer = new LockWriter(home, (m) => errors.push(m));
    await writer.write(lockOf(1));
    const reader = await fsp.open(serviceLockPath(home), 'r');
    try {
      await writer.write(lockOf(2));
    } finally {
      await reader.close();
    }
    expect(errors).toHaveLength(1);
    expect((await readServiceLock(home))?.port).toBe(1);
    await writer.write(lockOf(2));
    expect((await readServiceLock(home))?.port).toBe(2);
    expect(await fsp.readdir(home)).toEqual(['service.lock']);
  });

  it('close() waits for the write in flight and refuses later ones, so a removed lock stays removed', async () => {
    const writer = new LockWriter(home, (m) => errors.push(m));
    const inFlight = writer.write(lockOf(1));
    await writer.close();
    await inFlight;
    expect((await readServiceLock(home))?.port).toBe(1);
    await fsp.rm(serviceLockPath(home));
    await writer.write(lockOf(2));
    expect(await fsp.readdir(home)).toEqual([]);
  });
});
