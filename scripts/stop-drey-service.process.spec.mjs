/**
 * What the installer and the uninstaller say to a running Drey Service (`build/announce-update.ps1`,
 * `build/stop-drey-service.ps1`), over real processes with a fake service on a port and a home of its own. Windows only,
 * as both are.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises';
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
  if (req.url === '/update') return void req.on('data', (chunk) => console.log(String(chunk))).on('end', () => res.end('{"ok":true}'));
  res.end('{"ok":true}', () => process.exit(0));
});
server.listen(0, '127.0.0.1', () => console.log(server.address().port));
`;

describe('the uninstaller and a running Drey Service', () => {
  let home;
  let service;
  let said;
  let others;

  beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'drey-uninstall-'));
    said = '';
    service = null;
    others = [];
  });

  afterEach(async () => {
    for (const one of [service, ...others]) {
      if (one === null || one.exitCode !== null || one.signalCode !== null) continue;
      const gone = new Promise((resolve) => one.once('exit', resolve));
      one.kill();
      await gone;
    }
    await rm(home, { recursive: true, force: true });
  });

  async function startService(mode, program = process.execPath, ...args) {
    service = spawn(program, ['-e', FAKE, mode, ...args], { stdio: ['ignore', 'pipe', 'inherit'] });
    service.stdout.on('data', (chunk) => (said += chunk));
    await new Promise((resolve) => service.stdout.once('data', resolve));
    const lock = { pid: service.pid, port: Number(said.trim()), token: 'fake-token' };
    await writeFile(path.join(home, 'service.lock'), JSON.stringify(lock));
  }

  /** The service's program as a copy in the runtime folder of its home. */
  async function copiedProgram() {
    const folder = path.join(home, 'runtime', 'electron-1');
    await mkdir(folder, { recursive: true });
    await copyFile(process.execPath, path.join(folder, 'drey-service.exe'));
    return path.join(folder, 'drey-service.exe');
  }

  const DREY = 'C:\\Program Files\\Drey';

  /** A process a part started: it goes on when the service has left. `app`: the Drey its note names; none without. */
  async function startOther(program, app) {
    const other = spawn(program, ['-e', "console.log('up'); setInterval(() => {}, 1000)"], { stdio: ['ignore', 'pipe', 'inherit'] });
    others.push(other);
    await new Promise((resolve) => other.stdout.once('data', resolve));
    if (app !== undefined) await note(other.pid, `${app}\\drey.exe`);
    return other;
  }

  async function note(pid, app) {
    const users = path.join(home, 'runtime', 'users');
    await mkdir(users, { recursive: true });
    await writeFile(path.join(users, `${pid}.a1.json`), JSON.stringify({ versions: ['electron-1'], app }));
    return path.join(users, `${pid}.a1.json`);
  }

  const uninstallStep = (installDir, waitSeconds) => step('stop-drey-service.ps1', installDir, waitSeconds);
  const installStep = (installDir, ...options) => step('announce-update.ps1', installDir, 10, ...options);

  /** Async: the fake's output is read while the script runs. */
  function step(name, installDir, waitSeconds = 10, ...options) {
    const script = path.join(build, name);
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-InstallDir', installDir, '-ServiceHome', home, '-WaitSeconds', String(waitSeconds), ...options];
    const run = spawn('powershell.exe', args, { stdio: 'ignore' });
    return new Promise((resolve) => run.once('exit', resolve));
  }

  const ownFolder = () => path.dirname(process.execPath);

  it('is what the installer script runs before it deletes, and only when not updating', async () => {
    const script = await readFile(path.join(build, 'installer.nsh'), 'utf8');
    expect(script).toMatch(/!ifdef BUILD_UNINSTALLER\s+\$\{ifNot\} \$\{isUpdated\}\s+!insertmacro dreyStopService\s+\$\{endIf\}\s+!else\s+!insertmacro dreyAnnounceUpdate ""\s+!endif/);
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

  it('ends one that does not answer, in either folder, and only when it is of this install', async () => {
    if (!onWindows) return;
    for (const [start, theirs, ours] of [
      [() => startService('deaf'), `${ownFolder()}-other`, ownFolder()],
      [async () => startService('deaf', await copiedProgram(), '--app', 'C:\\Program Files\\Drey\\drey.exe'), 'C:\\Program Files\\Drey dev', 'C:\\Program Files\\Drey'],
    ]) {
      said = '';
      await start();
      const gone = new Promise((resolve) => service.once('exit', resolve));
      expect(await uninstallStep(theirs, 1)).toBe(0);
      expect(said).not.toContain('/shutdown');
      expect(service.exitCode).toBeNull();
      expect(await uninstallStep(ours, 1)).toBe(0);
      expect(said).toContain('/shutdown');
      await gone;
    }
    expect(existsSync(path.join(home, 'runtime'))).toBe(false);
  });

  it('has nothing to do without a service', async () => {
    if (!onWindows) return;
    expect(await uninstallStep(ownFolder())).toBe(0);
    expect(await installStep(ownFolder())).toBe(0);
  });

  it('ends one that runs from its own folder for this install, and removes that folder and nothing else of the home', async () => {
    if (!onWindows) return;
    await writeFile(path.join(home, 'config.json'), '{}');
    await mkdir(path.join(home, 'elsewhere'));
    await writeFile(path.join(home, 'elsewhere', 'mine.txt'), '');
    await startService('polite', await copiedProgram(), '--app', 'C:\\Program Files\\Drey\\drey.exe');
    await symlink(path.join(home, 'elsewhere'), path.join(home, 'runtime', 'linked'), 'junction');
    expect(await uninstallStep('C:\\Program Files\\Drey')).toBe(0);
    expect(said).toContain('POST /shutdown Bearer fake-token');
    expect(existsSync(path.join(home, 'runtime'))).toBe(false);
    expect(existsSync(path.join(home, 'config.json'))).toBe(true);
    expect(existsSync(path.join(home, 'elsewhere', 'mine.txt'))).toBe(true);
  });

  it("leaves another Drey's service in that folder alone, and the folder with it", async () => {
    if (!onWindows) return;
    const program = await copiedProgram();
    await startService('polite', program, '--app', 'C:\\Program Files\\Drey dev\\drey.exe');
    const other = await startOther(program, DREY);
    expect(await uninstallStep('C:\\Program Files\\Drey')).toBe(0);
    expect(said).not.toContain('/shutdown');
    expect(existsSync(program)).toBe(true);
    expect(other.exitCode).toBeNull();
    await rm(path.join(home, 'service.lock'));
    expect(await uninstallStep('C:\\Program Files\\Drey')).toBe(0);
    expect([service.exitCode, other.exitCode]).toEqual([null, null]);
  });

  it('ends what a part left running from that folder, and no program of the same name elsewhere', async () => {
    if (!onWindows) return;
    const program = await copiedProgram();
    const beside = path.join(home, 'runtime-of-mine', 'drey-service.exe');
    await mkdir(path.dirname(beside));
    await copyFile(process.execPath, beside);
    await startService('deaf', program, '--app', 'C:\\Program Files\\Drey\\drey.exe');
    const [left, mine] = [await startOther(program, DREY), await startOther(beside)];
    const gone = new Promise((resolve) => left.once('exit', resolve));
    expect(await uninstallStep('C:\\Program Files\\Drey', 1)).toBe(0);
    await gone;
    expect(existsSync(path.join(home, 'runtime'))).toBe(false);
    expect(mine.exitCode).toBeNull();
  });

  it("leaves what a part of another Drey left running, and the folder, also while that Drey's service is not there", async () => {
    if (!onWindows) return;
    const program = await copiedProgram();
    const [ours, theirs, unnoted, reused] = [await startOther(program, DREY), await startOther(program, `${DREY} dev`), await startOther(program), await startOther(program)];
    const old = await note(reused.pid, `${DREY}\\drey.exe`);
    await utimes(old, new Date(0), new Date(0));
    const gone = new Promise((resolve) => ours.once('exit', resolve));
    expect(await uninstallStep(DREY)).toBe(0);
    await gone;
    expect([theirs, unnoted, reused].map((one) => one.exitCode)).toEqual([null, null, null]);
    expect(existsSync(program)).toBe(true);
  });

  it('leaves the folder while a program from elsewhere is noted for it, and takes no reused number of an old lock for a service', async () => {
    if (!onWindows) return;
    const program = await copiedProgram();
    const elsewhere = await startOther(process.execPath, `${DREY} dev`);
    const left = await startOther(program, DREY);
    const lock = path.join(home, 'service.lock');
    await writeFile(lock, JSON.stringify({ pid: elsewhere.pid, port: 1, token: 'fake-token' }));
    await utimes(lock, new Date(0), new Date(0));
    const gone = new Promise((resolve) => left.once('exit', resolve));
    expect(await uninstallStep(DREY)).toBe(0);
    await gone;
    expect(existsSync(program)).toBe(true);
    const over = new Promise((resolve) => elsewhere.once('exit', resolve));
    elsewhere.kill();
    await over;
    expect(await uninstallStep(DREY)).toBe(0);
    expect(existsSync(path.join(home, 'runtime'))).toBe(false);
  });

  it('is told of an installation: one in its own folder goes on, one in the install folder hands over and leaves', async () => {
    if (!onWindows) return;
    await startService('polite', await copiedProgram());
    expect(await installStep(ownFolder())).toBe(0);
    expect(said).toContain('POST /update Bearer fake-token');
    expect(said).toContain(`{"installer":${process.pid}}`);
    expect(said).not.toContain('/shutdown');
    expect(service.exitCode).toBeNull();
    const gone = new Promise((resolve) => service.once('exit', resolve));
    service.kill();
    await gone;

    said = '';
    await startService('polite');
    expect(await installStep(`${ownFolder()}-other`)).toBe(0);
    expect(await installStep(ownFolder(), '-OwnFolderOnly')).toBe(0);
    expect(service.exitCode).toBeNull();
    expect(await installStep(ownFolder())).toBe(0);
    expect(said).toContain('POST /shutdown Bearer fake-token');
    expect(said).not.toContain('/update');
  });
});
