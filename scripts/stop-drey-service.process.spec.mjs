/**
 * The uninstaller's step that asks a running Drey Service to end (`build/stop-drey-service.ps1`), over real processes
 * with a fake service on a port and a home of its own. Windows only, as the uninstaller is.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const build = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'build');
const onWindows = process.platform === 'win32';

/** Answers its stop call by leaving; `deaf` hears it and neither answers nor leaves. */
const FAKE = `
const http = require('node:http');
const server = http.createServer((req, res) => {
  console.log(req.method + ' ' + req.url + ' ' + req.headers.authorization);
  if (process.argv[1] === 'deaf') return;
  res.end('{"ok":true}', () => process.exit(0));
});
server.listen(0, '127.0.0.1', () => console.log(server.address().port));
`;

describe('the uninstaller and a running Drey Service', () => {
  let home;
  let service;
  let said;

  beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'drey-uninstall-'));
    said = '';
    service = null;
  });

  afterEach(async () => {
    if (service !== null && service.exitCode === null) {
      const gone = new Promise((resolve) => service.once('exit', resolve));
      service.kill();
      await gone;
    }
    await rm(home, { recursive: true, force: true });
  });

  async function startService(mode) {
    service = spawn(process.execPath, ['-e', FAKE, mode], { stdio: ['ignore', 'pipe', 'inherit'] });
    service.stdout.on('data', (chunk) => (said += chunk));
    await new Promise((resolve) => service.stdout.once('data', resolve));
    const lock = { pid: service.pid, port: Number(said.trim()), token: 'fake-token' };
    await writeFile(path.join(home, 'service.lock'), JSON.stringify(lock));
  }

  /** Async: the fake's output is read while the script runs. */
  function uninstallStep(installDir, waitSeconds = 10) {
    const script = path.join(build, 'stop-drey-service.ps1');
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-InstallDir', installDir, '-ServiceHome', home, '-WaitSeconds', String(waitSeconds)];
    const run = spawn('powershell.exe', args, { stdio: 'ignore' });
    return new Promise((resolve) => run.once('exit', resolve));
  }

  const ownFolder = () => path.dirname(process.execPath);

  it('is what the installer script runs before it deletes, and only when not updating', async () => {
    const script = await readFile(path.join(build, 'installer.nsh'), 'utf8');
    expect(script).toMatch(/\$\{ifNot\} \$\{isUpdated\}\s+!insertmacro dreyStopService/);
  });

  it('asks a service of this install to end, with its token, and waits until it is gone', async () => {
    if (!onWindows) return;
    await startService('polite');
    expect(await uninstallStep(ownFolder())).toBe(0);
    expect(said).toContain('POST /shutdown Bearer fake-token');
    expect(spawnSync('tasklist', ['/FI', `PID eq ${service.pid}`, '/NH']).stdout.toString()).not.toContain(String(service.pid));
  });

  it('leaves the service of another install alone', async () => {
    if (!onWindows) return;
    await startService('polite');
    expect(await uninstallStep(`${ownFolder()}-other`)).toBe(0);
    expect(said).not.toContain('/shutdown');
    expect(service.exitCode).toBeNull();
  });

  it('gives up on a service that does not answer, and ends nothing', async () => {
    if (!onWindows) return;
    await startService('deaf');
    expect(await uninstallStep(ownFolder(), 2)).toBe(1);
    expect(said).toContain('/shutdown');
    expect(service.exitCode).toBeNull();
  });

  it('has nothing to do without a service', async () => {
    if (!onWindows) return;
    expect(await uninstallStep(ownFolder())).toBe(0);
  });
});
