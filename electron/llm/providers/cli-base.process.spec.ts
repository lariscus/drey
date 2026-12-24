import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LlmCapabilities } from '../../../shared/llm';
import { CliProviderBase } from './cli-base';
import { endRunningClis } from './cli-process';
import type { CliLineHandler } from './cli-reply';

const folder = mkdtempSync(join(tmpdir(), 'drey-cli-cwd-'));
// Windows frees a stopped program's working folder a moment after the program is gone.
afterAll(() => rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

/** The CLI base against real processes: a program that is missing, and a stop that reaches what the CLI started. */
class Cli extends CliProviderBase {
  readonly id = 'claude-code' as const;
  protected readonly handleLine: CliLineHandler = (line, sink) => sink.delta(line);
  constructor(protected readonly exe: string, private readonly args: string[] = []) {
    super();
  }
  capabilities(): LlmCapabilities {
    throw new Error('not asked');
  }
  protected workdir(): string {
    return folder;
  }
  protected buildArgs(): string[] {
    return this.args;
  }
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('a CLI that is not installed', () => {
  const missing = new Cli('drey-no-such-cli');

  it('is named as such by a chat', async () => {
    await expect(missing.chat([{ role: 'user', content: 'Hi' }])).rejects.toThrow(/drey-no-such-cli was not found.*PATH/);
  });

  it('is named as such by the connection test, once', async () => {
    const result = await missing.testConnection();
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/drey-no-such-cli was not found/);
    expect(result.message.match(/PATH/g)).toHaveLength(1);
  });
});

describe('a running CLI', () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'drey-cli-'))));
  afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

  /** A CLI that starts a program that would run on, and says its pid. */
  const cli = (): Cli => {
    const script = join(dir, 'cli.cjs');
    writeFileSync(script, "const c = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(Object, 1000)'], { stdio: 'ignore' }); console.log(c.pid); setInterval(Object, 1000);");
    return new Cli('node', [script]);
  };

  it('is ended by Stop with the programs it started', async () => {
    const stop = new AbortController();
    let started = 0;
    const chat = cli().chat([{ role: 'user', content: 'Hi' }], {
      signal: stop.signal,
      onDelta: (pid) => {
        started = Number(pid);
        stop.abort();
      },
    });
    await expect(chat).rejects.toMatchObject({ name: 'AbortError' });
    expect(started).toBeGreaterThan(0);
    await vi.waitFor(() => expect(alive(started)).toBe(false), { timeout: 20_000 });
  });

  it('is ended with them when Drey quits, before the quit goes on, and its turn hears nothing of it', async () => {
    const settled = vi.fn();
    const started = await new Promise<number>((resolve) => {
      cli().chat([{ role: 'user', content: 'Hi' }], { onDelta: (pid) => resolve(Number(pid)) }).then(settled, settled);
    });
    endRunningClis();
    await vi.waitFor(() => expect(alive(started)).toBe(false), { timeout: 20_000 });
    // The turn would answer a failure by taking the question out of its chat note.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(settled).not.toHaveBeenCalled();
  });
});
