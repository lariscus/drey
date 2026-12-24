import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { RunJobs } from './run-job';

/** A helper that never says a word. */
function silent(): ChildProcessWithoutNullStreams {
  return Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn() }) as unknown as ChildProcessWithoutNullStreams;
}

describe('RunJobs', () => {
  it('starts nothing where there are no jobs', async () => {
    const start = vi.fn(silent);
    expect(await new RunJobs({ platform: 'linux', log: () => undefined, start }).open('a')).toBeNull();
    expect(start).not.toHaveBeenCalled();
  });

  it('goes without when the helper cannot even be started', async () => {
    const log = vi.fn();
    const start = (): never => {
      throw new Error('spawn UNKNOWN');
    };
    expect(await new RunJobs({ platform: 'win32', log, start }).open('a')).toBeNull();
    expect(log).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('spawn UNKNOWN'));
  });

  it('waits for a helper that is too slow once, and starts none for the commands after it', async () => {
    const log = vi.fn();
    const start = vi.fn(silent);
    const jobs = new RunJobs({ platform: 'win32', log, start, readyTimeoutMs: 1 });
    expect(await jobs.open('a')).toBeNull();
    expect(await jobs.open('b')).toBeNull();
    expect(start).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
  });
});
