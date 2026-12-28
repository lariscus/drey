import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawnService } from './launch';

describe('service-start.log', () => {
  let home = '';
  const log = (): string => readFileSync(path.join(home, 'service-start.log'), 'utf8');
  const start = (script: string): number => spawnService({ command: process.execPath, args: ['-e', script], env: { ELECTRON_RUN_AS_NODE: '1' } }, home)!;
  const said = (text: string) => vi.waitFor(() => expect(log()).toContain(text), { timeout: 20_000 });

  beforeEach(() => void (home = mkdtempSync(path.join(tmpdir(), 'drey-start-log-'))));
  afterEach(() => rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

  it('keeps what a service that died said, and how it ended, when the next one starts', async () => {
    const first = start("console.error('the last words'); process.exitCode = 7");
    await said(`(pid ${first}) ended with exit code 7`);
    const second = start("console.log('here again')");
    await said(`(pid ${second}) ended with exit code 0`);
    expect(log()).toMatch(new RegExp(`\\(pid ${first}\\) started[^]*the last words[^]*exit code 7[^]*\\(pid ${second}\\) started[^]*here again`));
  }, 60_000);

  it('grows over 1 MB for one start at most: then the last half stays', async () => {
    writeFileSync(path.join(home, 'service-start.log'), `old${'x'.repeat(1024 * 1024)}new\n`);
    const pid = start('');
    await said(`(pid ${pid}) ended`);
    expect(log()).toMatch(/^x+new\n/);
    expect(statSync(path.join(home, 'service-start.log')).size).toBeLessThan(600 * 1024);
  }, 60_000);
});
