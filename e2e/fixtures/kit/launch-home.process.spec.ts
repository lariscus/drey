import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { stopEngineOf } from './launch-home';

describe('stopEngineOf', () => {
  let home = '';
  let child: ChildProcess;

  /** Runs `script` and leaves a lock of the home that names it. */
  async function running(script: string): Promise<void> {
    child = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    const [said] = (await once(child.stdout!, 'data')) as [Buffer];
    fs.writeFileSync(path.join(home, '.drey-engine', 'service.lock'), JSON.stringify({ pid: child.pid, port: Number(said.toString()), token: 'one' }));
  }

  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-e2e-home-'));
    fs.mkdirSync(path.join(home, '.drey-engine'));
  });
  afterEach(() => {
    child.kill('SIGKILL');
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it('leaves the program alone that got the number of a service that died', async () => {
    await running("console.log('1'); setInterval(() => {}, 1000)");
    await stopEngineOf(home);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect([child.exitCode, child.signalCode]).toEqual([null, null]);
  }, 60_000);

  it('ends the service that answers with the password of the lock', async () => {
    await running("const s = require('node:http').createServer((q, a) => { a.statusCode = q.headers.authorization === 'Bearer one' ? 200 : 401; a.end(); }).listen(0, '127.0.0.1', () => console.log(s.address().port))");
    const gone = once(child, 'exit');
    await stopEngineOf(home);
    await gone;
  }, 60_000);
});
