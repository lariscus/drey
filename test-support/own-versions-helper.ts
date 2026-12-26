/**
 * A throw-away computer for the specs of the helper outside Drey (`build/own-versions-helper.ps1`): a small program
 * stands for Drey and for its installer, a file stands for each box. Windows only, as the helper is.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import { POWERSHELL } from '../electron/own-versions/helper-launch';

export const onWindows = process.platform === 'win32';
export const build = path.resolve(__dirname, '..', 'build');

/**
 * Notes that it ran, with its arguments. Beside it, `<name>.exit` holds its exit code, `<name>.removes` a file it deletes, `<name>.report` the file it writes
 * to say it is up, and `<name>.stays` keeps it running while it is there.
 */
const PROGRAM = `
using System; using System.IO; using System.Threading;
public static class Program {
  public static int Main(string[] args) {
    string own = System.Reflection.Assembly.GetExecutingAssembly().Location;
    string at = Path.Combine(Path.GetDirectoryName(own), Path.GetFileNameWithoutExtension(own));
    File.AppendAllText(at + ".ran", string.Join(" ", args) + "\\n");
    if (File.Exists(at + ".removes")) File.Delete(File.ReadAllText(at + ".removes"));
    if (File.Exists(at + ".report")) File.WriteAllText(File.ReadAllText(at + ".report"), "{}");
    for (int i = 0; i < 600 && File.Exists(at + ".stays"); i++) Thread.Sleep(100);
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
  title: 'Drey', wait: 'Wait', showLog: 'Log', close: 'Close', goBack: 'Go back', cancel: 'Cancel', unknown: 'cannot say', cutOff: 'cut off', gone: 'gone', goneText: 'not there', brokeOff: 'broke off', goneNoInstaller: 'no installer', installAgain: 'Again', failed: 'not finished', mayNotRun: 'may not run', changedPackage: '%NAME% changed', stillOpen: 'still open',
  underway: 'underway', notStarted: 'did not start', notStartedText: 'no report', backTo: 'Back', changedFile: 'another checksum', question: 'Go back?', questionText: 'Changed: %CHANGED%.',
};

export interface Order {
  readonly id: string;
  readonly setup?: string;
  readonly sha256?: string;
  /** Fields of the order that differ. */
  readonly more?: Readonly<Record<string, unknown>>;
}

/** Sets one up before every test of the file, and takes it away with every process it started. */
// eslint-disable-next-line max-lines-per-function -- the hooks and what they share
export function useHelperBench() {
  let program = '';
  let shared = '';
  let folder = '';
  let versions = '';
  let started: ChildProcess[] = [];

  beforeAll(() => {
    if (!onWindows) return;
    shared = mkdtempSync(path.join(tmpdir(), 'drey-helper-program-'));
    program = path.join(shared, 'program.exe');
    writeFileSync(path.join(shared, 'program.cs'), PROGRAM);
    const made = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', "Add-Type -TypeDefinition (Get-Content -Raw program.cs) -OutputAssembly program.exe -OutputType WindowsApplication"], { cwd: shared, encoding: 'utf8', windowsHide: true });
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
    for (const name of ['drey', 'older', 'own', 'open', 'setup', 'editor']) await untilFree(name);
    rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  });

  const appFile = (name: string): string => path.join(folder, 'app', name);
  const ran = (name: string): string[] => (existsSync(appFile(`${name}.ran`)) ? readFileSync(appFile(`${name}.ran`), 'utf8').split('\n').slice(0, -1) : []);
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
  /** The change that is not finished. */
  const change = (): Record<string, unknown> | null => (existsSync(path.join(versions, 'change.json')) ? (JSON.parse(readFileSync(path.join(versions, 'change.json'), 'utf8')) as { change: Record<string, unknown> }).change : null);

  /** Puts the program there under this name, and answers its checksum. */
  function put(name: string): string {
    copyFileSync(program, appFile(`${name}.exe`));
    return createHash('sha256').update(readFileSync(program)).digest('hex');
  }


  /** Writes an order; `setup` is the name of its installer. Answers the file of the report. */
  function order(file: 'change.json' | 'way-back.json', { id, setup, sha256, more = {} }: Order): string {
    const installer = setup === undefined ? null : { path: appFile(`${setup}.exe`), sha256: sha256 ?? put(setup) };
    // On the way back there is no further one to offer.
    const { backTo, ...last } = WORDS;
    const wanted = { format: 1, change: { id, kind: file === 'change.json' ? 'install' : 'back', at: '2026-12-25T13:20:00.000Z', from: { id: 'a' }, to: { id: 'b', label: 'Drey 0.10.0-rc.2', plugins: {} } }, program: appFile('drey.exe'), installer, log: appFile('drey.log'), words: file === 'change.json' ? { ...last, backTo } : last, ...more };
    writeFileSync(path.join(versions, file), JSON.stringify(wanted));
    return path.join(versions, 'up.json');
  }

  function helper(...args: string[]): Promise<number | null> {
    return powershell('-ExecutionPolicy', 'Bypass', '-File', path.join(versions, 'own-versions-helper.ps1'), ...args, '-ReportSeconds', '1', '-LeaveSeconds', '2', '-CloseSeconds', '1', '-EndSeconds', '1', '-ServiceSeconds', '2', '-Editor', appFile('editor.exe')); // never the real one: a test opens no window
  }

  function powershell(...args: string[]): Promise<number | null> {
    const child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', ...args], { stdio: 'inherit', cwd: versions, windowsHide: true });
    started.push(child);
    return new Promise((resolve) => child.once('exit', resolve));
  }

  function start(file: string): ChildProcess {
    const child = spawn(file, [], { stdio: 'ignore', windowsHide: true });
    started.push(child);
    return child;
  }

  return { appFile, ran, startedOnce, boxes, change, put, order, helper, powershell, start, versions: () => versions, folder: () => folder };
}
