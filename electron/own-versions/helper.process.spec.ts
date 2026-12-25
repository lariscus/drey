/**
 * The helper outside Drey (`build/own-versions-helper.ps1`) over real processes: a small program stands for Drey and for
 * its installer, a file stands for each box, and every folder is a throw-away one. Windows only, as the helper is.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { POWERSHELL } from './helper-launch';

const onWindows = process.platform === 'win32';
const build = path.resolve(__dirname, '..', '..', 'build');

/**
 * Notes that it ran, with its arguments. Beside it, `<name>.exit` holds its exit code, `<name>.report` the file it writes
 * to say it is up, and `<name>.stays` keeps it running.
 */
const PROGRAM = `
using System; using System.IO; using System.Threading;
public static class Program {
  public static int Main(string[] args) {
    string own = System.Reflection.Assembly.GetExecutingAssembly().Location;
    string at = Path.Combine(Path.GetDirectoryName(own), Path.GetFileNameWithoutExtension(own));
    File.AppendAllText(at + ".ran", string.Join(" ", args) + "\\n");
    if (File.Exists(at + ".report")) File.WriteAllText(File.ReadAllText(at + ".report"), "{}");
    if (File.Exists(at + ".stays")) Thread.Sleep(60000);
    return File.Exists(at + ".exit") ? int.Parse(File.ReadAllText(at + ".exit")) : 0;
  }
}`;

/** Answers with the lines of `answers`, and notes what each box said. */
const BOX = `
function Show-Box([string]$Title, [string]$Heading, [string]$Text, [string[]]$Buttons, [string]$CloseWhen = '', [string]$Program = '') {
  Add-Content -LiteralPath (Join-Path $PSScriptRoot 'boxes') -Encoding UTF8 -Value "$Heading|$Text|$($Buttons -join ',')"
  $left = @(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'answers') -ErrorAction SilentlyContinue)
  if ($left.Count -eq 0) { return -1 }
  Set-Content -LiteralPath (Join-Path $PSScriptRoot 'answers') -Value @($left | Select-Object -Skip 1)
  return [int]$left[0]
}`;

const WORDS = {
  title: 'Drey', wait: 'Wait', showLog: 'Log', close: 'Close', goBack: 'Go back', cancel: 'Cancel', unknown: 'cannot say', cutOff: 'cut off', stillOpen: 'still open',
  underway: 'underway', notStarted: 'did not start', notStartedText: 'no report', backTo: 'Back', changedFile: 'another checksum', question: 'Go back?', questionText: 'Changed: %CHANGED%.',
};

let program = '';
let shared = '';
let folder = '';
let versions = '';
let started: ChildProcess[] = [];
let server: Server | null = null;

beforeAll(() => {
  if (!onWindows) return;
  shared = mkdtempSync(path.join(tmpdir(), 'drey-helper-program-'));
  program = path.join(shared, 'program.exe');
  writeFileSync(path.join(shared, 'program.cs'), PROGRAM);
  const made = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', "Add-Type -TypeDefinition (Get-Content -Raw program.cs) -OutputAssembly program.exe -OutputType WindowsApplication"], { cwd: shared, encoding: 'utf8' });
  if (!existsSync(program)) throw new Error(made.stderr);
});

afterAll(() => {
  if (shared !== '') rmSync(shared, { recursive: true, force: true });
});

beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'drey-helper-'));
  versions = path.join(folder, 'home', 'versions');
  mkdirSync(path.join(folder, 'app'), { recursive: true });
  mkdirSync(versions, { recursive: true });
  copyFileSync(path.join(build, 'own-versions-helper.ps1'), path.join(versions, 'own-versions-helper.ps1'));
  writeFileSync(path.join(versions, 'own-versions-box.ps1'), BOX);
});

afterEach(async () => {
  const ended = started.filter(({ exitCode, signalCode }) => exitCode === null && signalCode === null).map((child) => new Promise((resolve) => child.once('exit', resolve).kill()));
  await Promise.all(ended);
  started = [];
  await new Promise((resolve) => (server === null ? resolve(null) : server.close(resolve)));
  server = null;
  for (const name of ['drey', 'older', 'setup']) await untilFree(name);
  rmSync(folder, { recursive: true, force: true });
});

const appFile = (name: string): string => path.join(folder, 'app', name);
const ran = (name: string): string[] => (existsSync(appFile(`${name}.ran`)) ? readFileSync(appFile(`${name}.ran`), 'utf8').trimEnd().split('\n') : []);
/** The helper starts Drey and does not wait for it. */
async function startedOnce(name: string): Promise<void> {
  while (ran(name).length === 0) await pause(20);
  expect(ran(name)).toHaveLength(1);
}

/** Windows lets nobody write to the file of a program that runs. */
async function untilFree(name: string): Promise<void> {
  while (existsSync(appFile(`${name}.exe`))) {
    try {
      closeSync(openSync(appFile(`${name}.exe`), 'r+'));
      return;
    } catch {
      await pause(20);
    }
  }
}

const boxes = (): string[] => (existsSync(path.join(versions, 'boxes')) ? readFileSync(path.join(versions, 'boxes'), 'utf8').replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/) : []);
const change = (): Record<string, unknown> | null => (existsSync(path.join(versions, 'change.json')) ? (JSON.parse(readFileSync(path.join(versions, 'change.json'), 'utf8')) as Record<string, unknown>) : null);

/** Puts the program there under this name, and answers its checksum. */
function put(name: string): string {
  copyFileSync(program, appFile(`${name}.exe`));
  return createHash('sha256').update(readFileSync(program)).digest('hex');
}

interface Order {
  readonly id: string;
  readonly setup?: string;
  readonly sha256?: string;
}

/** Writes an order; `setup` is the name of its installer. */
function order(file: 'order.json' | 'way-back.json', { id, setup, sha256 }: Order): string {
  const report = path.join(versions, `up-${id}.json`);
  const installer = setup === undefined ? null : { path: appFile(`${setup}.exe`), sha256: sha256 ?? put(setup) };
  const wanted = { format: 1, change: { id, kind: file === 'order.json' ? 'install' : 'back', at: '2026-12-25T13:20:00.000Z', from: { id: 'a' }, to: { id: 'b', label: 'Drey 0.10.0-rc.2', plugins: {} } }, program: appFile('drey.exe'), installer, report, log: appFile('drey.log'), words: WORDS };
  writeFileSync(path.join(versions, file), JSON.stringify(wanted));
  if (file === 'order.json') writeFileSync(path.join(versions, 'change.json'), JSON.stringify({ format: 1, ...wanted.change }));
  return report;
}

function helper(...args: string[]): Promise<number | null> {
  const child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(versions, 'own-versions-helper.ps1'), ...args, '-ReportSeconds', '1', '-LeaveSeconds', '2', '-CloseSeconds', '1', '-EndSeconds', '1', '-ServiceSeconds', '2'], { stdio: 'inherit' });
  started.push(child);
  return new Promise((resolve) => child.once('exit', resolve));
}

function start(file: string): ChildProcess {
  const child = spawn(file, [], { stdio: 'ignore' });
  started.push(child);
  return child;
}

describe('the helper of an installation', () => {
  it('installs what was kept, starts Drey, and is done once Drey reports', async () => {
    if (!onWindows) return;
    put('drey');
    const report = order('order.json', { id: 'one', setup: 'setup' });
    writeFileSync(appFile('drey.report'), report);
    expect(await helper('-Change')).toBe(0);
    expect(ran('setup')).toEqual(['--updated --force-run']);
    await startedOnce('drey');
    expect(boxes()).toEqual([]);
    expect(existsSync(report)).toBe(false);
    expect(change()).not.toBeNull(); // Drey settles it
  }, 60_000);

  it('runs no installer whose checksum is another one, and changes nothing', async () => {
    if (!onWindows) return;
    put('drey');
    put('setup');
    order('order.json', { id: 'one', setup: 'setup', sha256: '0'.repeat(64) });
    expect(await helper('-Change')).toBe(0);
    expect(ran('setup')).toEqual([]);
    expect(boxes()).toEqual(['another checksum||Close']);
    expect(change()).toBeNull();
    await startedOnce('drey');
  }, 60_000);

  it('drops the change when the owner cancels the installer', async () => {
    if (!onWindows) return;
    put('drey');
    order('order.json', { id: 'one', setup: 'setup' });
    writeFileSync(appFile('setup.exit'), '1');
    expect(await helper('-Change')).toBe(0);
    expect(change()).toBeNull();
    await startedOnce('drey');
    expect(boxes()).toEqual([]);
  }, 60_000);

  it('asks when no report comes, and goes back only on the answer', async () => {
    if (!onWindows) return;
    put('drey');
    order('order.json', { id: 'one', setup: 'setup' });
    const back = order('way-back.json', { id: 'two', setup: 'older' });
    writeFileSync(path.join(versions, 'answers'), '1\n0\n'); // Wait, then Back
    writeFileSync(appFile('older.report'), back); // stands for the older Drey that comes up
    expect(await helper('-Change')).toBe(0);
    expect(boxes()).toEqual(['did not start|no report|Back,Wait,Log', 'did not start|no report|Back,Wait,Log']);
    expect(ran('older')).toEqual(['--updated --force-run']);
    expect(change()).toMatchObject({ format: 1, id: 'two', kind: 'back', to: { label: 'Drey 0.10.0-rc.2' } });
  }, 60_000);

  it('is alone: a second one does nothing, and the first is seen while it works', async () => {
    if (!onWindows) return;
    put('drey');
    writeFileSync(appFile('drey.stays'), '');
    order('order.json', { id: 'one' });
    order('way-back.json', { id: 'two' });
    const ending = start(appFile('drey.exe'));
    const first = helper('-Change', '-Drey', String(ending.pid));
    while (!existsSync(path.join(versions, 'helper.lock'))) await pause(50);
    expect(() => readFileSync(path.join(versions, 'helper.lock'))).toThrow(/EBUSY|EPERM|EACCES/);
    expect(await helper('-Back')).toBe(3);
    expect(boxes()).toEqual(['underway||Close']);
    expect(await first).toBe(1); // Drey did not end
    expect(change()).toBeNull();
  }, 60_000);
});

describe('the way back from the Start menu', () => {
  it('asks with the names of the changed settings, ends a Drey without a window, and goes back', async () => {
    if (!onWindows) return;
    put('drey');
    writeFileSync(appFile('drey.stays'), '');
    const broken = start(appFile('drey.exe'));
    const report = order('way-back.json', { id: 'two', setup: 'older' });
    writeFileSync(appFile('older.report'), report);
    writeFileSync(path.join(versions, 'changed-settings.json'), JSON.stringify({ text: 'Text size' }));
    writeFileSync(path.join(versions, 'answers'), '0\n');
    const gone = new Promise((resolve) => broken.once('exit', resolve));
    const done = helper('-Back');
    await gone;
    rmSync(appFile('drey.stays'));
    expect(await done).toBe(0);
    expect(boxes()).toEqual(['Go back?|Changed: Text size.|Go back,Cancel']);
    await startedOnce('older');
  }, 60_000);

  it('changes nothing when the owner cancels, and says when the names are not known', async () => {
    if (!onWindows) return;
    put('drey');
    order('way-back.json', { id: 'two', setup: 'older' });
    writeFileSync(path.join(versions, 'answers'), '1\n');
    expect(await helper('-Back')).toBe(0);
    expect(boxes()).toEqual(['Go back?|Changed: cannot say.|Go back,Cancel']);
    expect(change()).toBeNull();
    expect(ran('older')).toEqual([]);
  }, 60_000);

  it('checks the kept installer before it closes Drey', async () => {
    if (!onWindows) return;
    put('drey');
    put('older');
    writeFileSync(appFile('drey.stays'), '');
    const drey = start(appFile('drey.exe'));
    order('way-back.json', { id: 'two', setup: 'older', sha256: '0'.repeat(64) });
    writeFileSync(path.join(versions, 'answers'), '0\n');
    expect(await helper('-Back')).toBe(0);
    expect(boxes().at(-1)).toBe('another checksum||Close');
    expect(drey.exitCode).toBeNull();
    expect(change()).toBeNull();
  }, 60_000);

  it('has the service of the newer version hand over; one that does not leave is ended, and he hears of it', async () => {
    if (!onWindows) return;
    const asked: string[] = [];
    server = createServer((request, response) => {
      asked.push(`${request.method} ${request.url} ${request.headers.authorization}`);
      request.resume();
      response.end('{"ok":true}');
    });
    const port = await new Promise<number>((resolve) => server!.listen(0, '127.0.0.1', () => resolve((server!.address() as { port: number }).port)));
    put('drey');
    put('service');
    writeFileSync(appFile('service.stays'), '');
    const service = start(appFile('service.exe'));
    writeFileSync(path.join(folder, 'home', 'service.lock'), JSON.stringify({ pid: service.pid, port, token: 'fake' }));
    const report = order('way-back.json', { id: 'two', setup: 'older' });
    writeFileSync(appFile('older.report'), report);
    writeFileSync(path.join(versions, 'answers'), '0\n');
    const gone = new Promise((resolve) => service.once('exit', resolve));
    expect(await helper('-Back')).toBe(0);
    await gone;
    expect(asked).toEqual(['POST /shutdown Bearer fake']);
    expect(boxes().at(-1)).toBe('Drey|cut off|Close');
  }, 60_000);
});

describe('the box of the helper', () => {
  it('can be seen though the helper is started hidden, and closes by itself when Drey is up', () => {
    if (!onWindows) return;
    copyFileSync(path.join(build, 'own-versions-box.ps1'), path.join(versions, 'own-versions-box.ps1'));
    writeFileSync(path.join(versions, 'up.json'), '{}');
    const script = '. ./own-versions-box.ps1; $said = Show-Box "Drey" "A box of a test" "It closes by itself." @("Wait") "up.json"; "$said $([DreyBox]::Seen)"';
    const { stdout, stderr } = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { cwd: versions, encoding: 'utf8', windowsHide: true });
    expect(stdout.trim(), stderr).toBe('-1 True');
  });
});
