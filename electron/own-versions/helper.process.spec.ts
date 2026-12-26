/**
 * The helper outside Drey (`build/own-versions-helper.ps1`) over real processes. When something goes wrong:
 * `helper-trouble.process.spec.ts`. Windows only, as the helper is.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import * as path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { build, onWindows, useHelperBench } from '../../test-support/own-versions-helper';
import { POWERSHELL } from './helper-launch';

const { appFile, ran, startedOnce, boxes, change, put, order, helper, start, versions, folder } = useHelperBench();
let server: Server | null = null;
afterEach(async () => {
  await new Promise((resolve) => (server === null ? resolve(null) : server.close(resolve)));
  server = null;
});

describe('the helper of an installation', () => {
  it('installs what was kept, starts Drey, and is done once Drey reports', async () => {
    if (!onWindows) return;
    put('drey');
    const report = order('change.json', { id: 'one', setup: 'setup' });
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
    order('change.json', { id: 'one', setup: 'setup', sha256: '0'.repeat(64) });
    expect(await helper('-Change')).toBe(0);
    expect(ran('setup')).toEqual([]);
    expect(boxes()).toEqual(['another checksum||Close']);
    expect(change()).toBeNull();
    await startedOnce('drey');
  }, 60_000);

  it('drops the change when the owner cancels the installer', async () => {
    if (!onWindows) return;
    put('drey');
    order('change.json', { id: 'one', setup: 'setup' });
    writeFileSync(appFile('setup.exit'), '1');
    expect(await helper('-Change')).toBe(0);
    expect(change()).toBeNull();
    await startedOnce('drey');
    expect(boxes()).toEqual([]);
  }, 60_000);

  it('asks when no report comes, and goes back only on the answer', async () => {
    if (!onWindows) return;
    put('drey');
    order('change.json', { id: 'one', setup: 'setup' });
    const back = order('way-back.json', { id: 'two', setup: 'older' });
    writeFileSync(path.join(versions(), 'answers'), '1\n0\n'); // Wait, then Back
    writeFileSync(appFile('older.report'), back); // stands for the older Drey that comes up
    expect(await helper('-Change')).toBe(0);
    expect(boxes()).toEqual(['did not start|no report|Back,Wait,Log', 'did not start|no report|Back,Wait,Log']);
    expect(ran('older')).toEqual(['--updated --force-run']);
    expect(change()).toMatchObject({ id: 'two', kind: 'back', to: { label: 'Drey 0.10.0-rc.2' } });
  }, 60_000);

  it('is alone: a second one does nothing, and the first is seen while it works', async () => {
    if (!onWindows) return;
    put('drey');
    writeFileSync(appFile('drey.stays'), '');
    order('change.json', { id: 'one' });
    order('way-back.json', { id: 'two' });
    const ending = start(appFile('drey.exe'));
    const first = helper('-Change', '-Drey', String(ending.pid));
    while (!existsSync(path.join(versions(), 'helper.lock'))) await pause(50);
    expect(() => readFileSync(path.join(versions(), 'helper.lock'))).toThrow(/EBUSY|EPERM|EACCES/);
    expect(await helper('-Back')).toBe(3);
    expect(await first).toBe(1); // Drey did not end
    expect(boxes()).toEqual(['underway||Close', 'still open||Close']);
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
    writeFileSync(path.join(versions(), 'changed-settings.json'), JSON.stringify({ text: 'Text size' }));
    writeFileSync(path.join(versions(), 'answers'), '0\n');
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
    writeFileSync(path.join(versions(), 'answers'), '1\n');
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
    writeFileSync(path.join(versions(), 'answers'), '0\n');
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
    writeFileSync(path.join(folder(), 'home', 'service.lock'), JSON.stringify({ pid: service.pid, port, token: 'fake' }));
    const report = order('way-back.json', { id: 'two', setup: 'older' });
    writeFileSync(appFile('older.report'), report);
    writeFileSync(path.join(versions(), 'answers'), '0\n');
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
    // Shown for real, but beside the screen and without a place in the task bar: a test opens no window on it.
    const beside = 'if (message == CREATED) { SetWindowLongW(window, -20, 0x80); SetWindowPos(window, IntPtr.Zero, -20000, -20000, 0, 0, 0x15); }';
    const box = readFileSync(path.join(build, 'own-versions-box.ps1'), 'utf8')
      .replace('static extern bool SetForegroundWindow(IntPtr window);', '$& [DllImport("user32.dll")] static extern int SetWindowLongW(IntPtr w, int i, int v); [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr w, IntPtr after, int x, int y, int cx, int cy, uint how);')
      .replaceAll('SetForegroundWindow(window);', '')
      .replace('if (message == CREATED) {', `${beside} $&`);
    writeFileSync(path.join(versions(), 'own-versions-box.ps1'), box);
    writeFileSync(path.join(versions(), 'up.json'), '{}');
    const script = '. ./own-versions-box.ps1; $said = Show-Box "Drey" "A box of a test" "It closes by itself." @("Wait") "up.json"; "$said $([DreyBox]::Seen)"';
    const { stdout, stderr } = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { cwd: versions(), encoding: 'utf8', windowsHide: true });
    expect(stdout.trim(), stderr).toBe('-1 True');
  });
});
