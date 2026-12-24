import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BATCH_MAX_SIZE, FLOW_HIGH_WATERMARK } from '../../shared/protocol';
import { HostCore, titleOf } from './host-core';
import type { HostNotice, HostSpawnRequest } from './host-messages';
import { PtyModuleError, type PtyProcess, type PtySpawner, type PtySpawnOptions } from './pty-port';

/** A PTY the spec drives by hand. */
class FakePty implements PtyProcess {
  readonly pid = 4242;
  paused = false;
  killed = false;
  readonly written: string[] = [];
  size: [number, number];
  private dataListener: (data: string) => void = () => undefined;
  private exitListener: (event: { exitCode: number; signal?: number }) => void = () => undefined;

  constructor(readonly options: PtySpawnOptions) {
    this.size = [options.cols, options.rows];
  }

  onData(listener: (data: string) => void): void {
    this.dataListener = listener;
  }
  onExit(listener: (event: { exitCode: number; signal?: number }) => void): void {
    this.exitListener = listener;
  }
  write(data: string): void {
    this.written.push(data);
  }
  resize(cols: number, rows: number): void {
    this.size = [cols, rows];
  }
  pause(): void {
    this.paused = true;
  }
  resume(): void {
    this.paused = false;
  }
  kill(): void {
    this.killed = true;
  }
  emit(data: string): void {
    this.dataListener(data);
  }
  exit(exitCode: number, signal?: number): void {
    this.exitListener({ exitCode, ...(signal !== undefined ? { signal } : {}) });
  }
}

class FakeSpawner implements PtySpawner {
  readonly ptys: FakePty[] = [];
  busyAnswer = false;
  spawn(options: PtySpawnOptions): PtyProcess {
    const pty = new FakePty(options);
    this.ptys.push(pty);
    return pty;
  }
  busy(): Promise<boolean> {
    return Promise.resolve(this.busyAnswer);
  }
}

function spawnRequest(sessionId: string, reqId = 1): HostSpawnRequest {
  return { type: 'spawn', reqId, sessionId, file: 'C:\\Windows\\System32\\cmd.exe', args: [], cwd: 'C:\\', env: {}, cols: 80, rows: 24 };
}

describe('HostCore', () => {
  let spawner: FakeSpawner;
  let sent: HostNotice[];
  let core: HostCore;

  beforeEach(() => {
    vi.useFakeTimers();
    spawner = new FakeSpawner();
    sent = [];
    core = new HostCore(spawner, (notice) => sent.push(notice));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
  }

  it('replies to a spawn with the pid and a title from the executable', async () => {
    core.handle(spawnRequest('s1', 7));
    await settle();
    expect(sent).toEqual([{ type: 'reply', reqId: 7, ok: true, value: { pid: 4242, title: 'cmd' } }]);
    expect(titleOf('/usr/bin/bash')).toBe('bash');
  });

  it('replies with an error for a duplicate session', async () => {
    core.handle(spawnRequest('s1', 1));
    core.handle(spawnRequest('s1', 2));
    await settle();
    expect(sent[1]).toMatchObject({ type: 'reply', reqId: 2, ok: false });
  });

  it('tags a spawn that failed for a reason the pane names: no node-pty, no shell (D-181)', async () => {
    const fail = (error: Error) => vi.spyOn(spawner, 'spawn').mockImplementationOnce(() => {
      throw error;
    });
    fail(new PtyModuleError(new Error('The specified module could not be found.')));
    core.handle(spawnRequest('s1', 1));
    fail(new Error('File not found: C:\\nope.exe'));
    core.handle(spawnRequest('s2', 2));
    fail(Object.assign(new Error('spawn bash ENOENT'), { code: 'ENOENT' }));
    core.handle(spawnRequest('s3', 3));
    fail(new Error('something else'));
    core.handle(spawnRequest('s4', 4));
    await settle();
    expect(sent).toEqual([
      { type: 'reply', reqId: 1, ok: false, error: expect.stringMatching(/^node-pty could not be loaded/), reason: 'module' },
      { type: 'reply', reqId: 2, ok: false, error: 'File not found: C:\\nope.exe', reason: 'shell' },
      { type: 'reply', reqId: 3, ok: false, error: 'spawn bash ENOENT', reason: 'shell' },
      { type: 'reply', reqId: 4, ok: false, error: 'something else' },
    ]);
  });

  it('batches output and forwards keystrokes and resizes', async () => {
    core.handle(spawnRequest('s1'));
    await settle();
    sent = [];
    const pty = spawner.ptys[0];
    pty.emit('he');
    pty.emit('llo');
    await vi.advanceTimersByTimeAsync(8);
    expect(sent).toEqual([{ type: 'data', sessionId: 's1', chunk: 'hello' }]);
    core.handle({ type: 'write', sessionId: 's1', data: 'dir\r' });
    core.handle({ type: 'resize', sessionId: 's1', cols: 120, rows: 30 });
    expect(pty.written).toEqual(['dir\r']);
    expect(pty.size).toEqual([120, 30]);
  });

  it('pauses a flooding PTY until the renderer acknowledges', async () => {
    core.handle(spawnRequest('s1'));
    await settle();
    const pty = spawner.ptys[0];
    const frame = 'x'.repeat(BATCH_MAX_SIZE);
    let frames = 0;
    while (!pty.paused && frames < 10) {
      pty.emit(frame);
      frames += 1;
    }
    expect(pty.paused).toBe(true);
    expect(frames * BATCH_MAX_SIZE).toBeGreaterThan(FLOW_HIGH_WATERMARK);
    core.handle({ type: 'ack', sessionId: 's1', bytes: frames * BATCH_MAX_SIZE });
    expect(pty.paused).toBe(false);
  });

  it('flushes pending output before the exit and forgets the session', async () => {
    core.handle(spawnRequest('s1'));
    await settle();
    sent = [];
    const pty = spawner.ptys[0];
    pty.emit('bye');
    pty.exit(3);
    expect(sent).toEqual([
      { type: 'data', sessionId: 's1', chunk: 'bye' },
      { type: 'exit', sessionId: 's1', exitCode: 3 },
    ]);
    expect(core.sessionCount).toBe(0);
    core.handle({ type: 'write', sessionId: 's1', data: 'late' });
    expect(pty.written).toEqual([]);
  });

  it('answers busy through the spawner', async () => {
    core.handle(spawnRequest('s1'));
    spawner.busyAnswer = true;
    core.handle({ type: 'busy', reqId: 9, sessionId: 's1' });
    await settle();
    expect(sent.at(-1)).toEqual({ type: 'reply', reqId: 9, ok: true, value: { busy: true } });
  });

  it('dispose kills every shell and waits for their exits', async () => {
    core.handle(spawnRequest('a', 1));
    core.handle(spawnRequest('b', 2));
    await settle();
    let done = false;
    const disposed = core.dispose().then(() => {
      done = true;
    });
    expect(spawner.ptys.every((pty) => pty.killed)).toBe(true);
    spawner.ptys[0].exit(0);
    await settle();
    expect(done).toBe(false);
    spawner.ptys[1].exit(0);
    await disposed;
    expect(done).toBe(true);
  });

  it('dispose gives up waiting after its timeout', async () => {
    core.handle(spawnRequest('a'));
    await settle();
    const disposed = core.dispose(100);
    await vi.advanceTimersByTimeAsync(100);
    await expect(disposed).resolves.toBeUndefined();
  });
});
