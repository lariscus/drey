/* eslint-disable @typescript-eslint/no-restricted-imports -- stands in for the host with its plugins: the terminals in the copied service */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { processAlive } from '../../packages/drey-service/src/boot-claim';
import { readServiceLock, type ServiceLock } from '../../packages/drey-service/src/service-lock';
import { meetHost, type HostLink } from '../../plugins/terminal/main/service-host/host-link';
import { partFolderIn, readHostRecord, type HostRecord } from '../../plugins/terminal/main/service-host/host-record';
import { killProcessTreeNow } from '../../plugins/terminal/main/tree-kill';
import { callService } from './service-calls';
import { ProcessLaunch } from './service-launch';
import { ServiceRuntime } from './service-runtime';

/**
 * An update of an installed Drey over a running terminal, with the real programs, and another service takes the place of the
 * first. On Windows both run from their copies, and the folder Drey is installed in goes and comes back. On Linux they run
 * from Drey's files, and each of these is replaced by a new one, as a package does it.
 */
const root = path.resolve(__dirname, '..', '..');
const place = mkdtempSync(path.join(os.tmpdir(), 'drey-terminal-update-'));
const at = (...steps: string[]): string => path.join(place, ...steps);
const app = at('Programs', 'drey', 'resources', 'app');
const windows = process.platform === 'win32';
const SYSTEM = windows
  ? { electron: 'electron.exe', drey: 'drey.exe', beside: ['icudtl.dat', 'v8_context_snapshot.bin'], file: 'cmd.exe', args: ['/q', '/k', 'echo before& ping -n 60 127.0.0.1'], printed: /before[\s\S]*TTL=/ }
  : { electron: 'electron', drey: 'drey', beside: ['icudtl.dat', 'v8_context_snapshot.bin', 'libffmpeg.so'], file: '/bin/sh', args: ['-c', 'echo before; while sleep 1; do echo step; done'], printed: /before[\s\S]*step/ };
let record: HostRecord | null = null;
const ends: Promise<unknown>[] = [];

async function install(): Promise<ProcessLaunch> {
  const { bundleService } = await import('../../scripts/bundle-service.mjs');
  const { buildPluginService } = await import('../../scripts/plugin-service.mjs');
  mkdirSync(app, { recursive: true });
  mkdirSync(at('home'));
  await bundleService(root, path.join(app, 'service-entry.js'));
  await buildPluginService(root, path.join(root, 'plugins', 'terminal'), path.join(app, 'plugins', 'terminal'));
  cpSync(path.join(root, 'node_modules', 'node-pty'), path.join(app, 'node_modules', 'node-pty'), { recursive: true, dereference: true });
  const electron = createRequire(__filename)('electron') as unknown as string;
  const program = at('Programs', 'drey', SYSTEM.drey);
  copyFileSync(path.join(path.dirname(electron), SYSTEM.electron), program);
  SYSTEM.beside.forEach((name) => copyFileSync(path.join(path.dirname(electron), name), at('Programs', 'drey', name)));
  const entry = path.join(app, 'service-entry.js');
  if (!windows) {
    const prepare: ServiceRuntime['prepare'] = async (parts) => ({ execPath: program, entry, app: null, drey: null, parts: parts.map(({ id, entry: file }) => ({ id, entry: file! })) });
    return new ProcessLaunch(at('home'), entry, at('plugins'), (line) => expect.fail(line), { prepare });
  }
  const runtime = new ServiceRuntime({ home: at('home'), program, electronVersion: '1.2.3', entry, drey: `${app}.asar`, plugins: [], ownPlugins: path.join(app, 'plugins'), log: (line) => expect.fail(line), leftOut: (id) => expect.fail(id) });
  return new ProcessLaunch(at('home'), entry, at('plugins'), (line) => expect.fail(line), runtime);
}

/** Windows refuses this while a program runs from the folder or holds a file of it open. */
function replaceFolder(): void {
  renameSync(at('Programs'), at('Programs gone'));
  renameSync(at('Programs gone'), at('Programs'));
}

/** Each new file comes beside the old one and takes its name; who has the old one open keeps it. */
function replaceFiles(): void {
  cpSync(at('Programs'), at('new'), { recursive: true });
  for (const entry of readdirSync(at('new'), { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const file = path.join(entry.parentPath, entry.name);
      renameSync(file, path.join(at('Programs'), path.relative(at('new'), file)));
    }
  }
}

const service = (other?: ServiceLock): Promise<ServiceLock> =>
  vi.waitFor(
    async () => {
      const lock = await readServiceLock(at('home'));
      expect(lock?.components?.['terminals']?.state).toBe(other === undefined ? 'stopped' : 'running');
      expect(lock!.pid).not.toBe(other?.pid);
      return lock!;
    },
    { timeout: 40_000, interval: 200 },
  );

/**
 * Waits for the end of these processes and of all below them, from now on. Windows gives a program's files free a moment
 * after its number is gone, and only a handle on the process tells when.
 */
async function watchEnd(pid: number): Promise<void> {
  if (!windows) {
    return;
  }
  const script = `$all = Get-CimInstance Win32_Process; $ids = @(${pid}); do { $n = $ids.Count; $ids += $all | ? { $_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids } | % ProcessId } while ($ids.Count -gt $n)
    $held = Get-Process -Id $ids -ErrorAction SilentlyContinue; $held | % { $null = $_.Handle }; 'ready'; $held | % { $_.WaitForExit() }`;
  const watch = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  ends.push(once(watch, 'exit'));
  await once(watch.stdout, 'data');
}

/** What a terminal printed, as a Drey hears it. */
function listen(link: HostLink): { text: string } {
  const heard = { text: link.greeting.sessions.map(({ replay }) => replay).join('') };
  link.onMessage((message) => {
    if (message.type === 'data') {
      heard.text += (message as unknown as { chunk: string }).chunk;
      link.send({ type: 'ack', sessionId: 's1', bytes: 1_000 });
    }
  });
  return heard;
}

afterEach(async () => {
  const lock = await readServiceLock(at('home'));
  if (lock !== null) {
    await watchEnd(lock.pid);
    await callService(lock, '/shutdown');
    await vi.waitFor(() => expect(processAlive(lock.pid)).toBe(false), { timeout: 20_000 });
  }
  const left = record !== null && processAlive(record.pid) ? record.pid : null;
  if (left !== null) {
    killProcessTreeNow(left);
  }
  await Promise.all(ends);
  vi.unstubAllEnvs();
  rmSync(place, { recursive: true, force: true });
  expect(left).toBeNull();
}, 60_000);

describe('a terminal through an update of Drey', () => {
  it('goes on while the files of Drey and the service are replaced, and ends with the last service', async () => {
    vi.stubEnv('DREY_SERVICE_TRAY', 'off');
    const launch = await install();
    vi.spyOn(process, 'cwd').mockReturnValue(at('Programs', 'drey'));
    await launch.spawn([{ id: 'terminal', entry: path.join(app, 'plugins', 'terminal', 'service', 'part.js'), prepare: async () => null, connect: async () => undefined }], null);
    const first = await service();
    const started = await callService(first, '/components/terminals/start');
    expect(started).toMatchObject({ ok: true });
    record = await readHostRecord(partFolderIn(at('home')));
    const drey = (await meetHost(record!, { role: 'drey', owner: 'mine' }))!;
    const before = listen(drey);
    const env = { SystemRoot: process.env['SystemRoot'] ?? 'C:\\Windows', PATH: process.env['PATH'] ?? '' };
    drey.send({ type: 'spawn', reqId: 1, sessionId: 's1', file: SYSTEM.file, args: [...SYSTEM.args], cwd: at('home'), env, cols: 80, rows: 24 });
    await vi.waitFor(() => expect(before.text).toMatch(SYSTEM.printed), { timeout: 20_000 });
    drey.close();

    (windows ? replaceFolder : replaceFiles)(); // the new version is there
    await watchEnd(first.pid); // the host and the shell hang below it
    expect(await callService(first, '/restart')).toMatchObject({ ok: true });
    await service(first);

    const again = (await meetHost(record!, { role: 'drey', owner: 'mine' }))!;
    const after = listen(again);
    expect(after.text).toMatch(SYSTEM.printed);
    const length = after.text.length;
    await vi.waitFor(() => expect(after.text.length).toBeGreaterThan(length), { timeout: 10_000 });
    again.close();
  }, 120_000);
});
