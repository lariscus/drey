import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LauncherLock } from './live-lock.mjs';
import { LiveProcesses } from './live-proc.mjs';

const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIVE = path.join(SCRIPTS, 'live.mjs');
const BUILD = path.join(SCRIPTS, 'live-build.mjs');

let root;
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'live-lock-process-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** req-1012, fix round item 2: a real second launcher exits with the reason while one holds the lock. */
describe('one launcher at a time, with real processes', () => {
  it('a second `live.mjs` is refused while this process holds the lock, and runs once it is given up', { timeout: 60_000 }, () => {
    const home = path.join(root, 'live');
    const lock = new LauncherLock(home, { procs: new LiveProcesses() });
    lock.acquire('try');
    const env = { ...process.env, USERPROFILE: root, HOME: root, APPDATA: root };
    for (const mark of ['DREY_LIVE_HOME', 'DREY_LIVE_BUILD', 'DREY_LIVE_TRIAL']) {
      delete env[mark];
    }
    const refused = spawnSync(process.execPath, [LIVE, 'dismiss', '--home', home], { env, encoding: 'utf8' });
    expect(refused.status).toBe(1);
    expect(refused.stderr).toMatch(new RegExp(`another launcher \\(pid ${process.pid}\\) is running \`try\``));
    lock.release();
    const ran = spawnSync(process.execPath, [LIVE, 'dismiss', '--home', home], { env, encoding: 'utf8' });
    expect(ran.status).toBe(0);
    expect(lock.holder()).toBeNull();
  });

  it('a build by hand is refused too while a launcher works, and changes nothing in the live home', { timeout: 60_000 }, () => {
    const home = path.join(root, 'live');
    const lock = new LauncherLock(home, { procs: new LiveProcesses() });
    lock.acquire('try');
    // A commit that does not exist: whatever happens, this spec never starts a real build.
    const build = () => spawnSync(process.execPath, [BUILD, 'no-such-commit', '--home', home], { env: { ...process.env, USERPROFILE: root, HOME: root, APPDATA: root }, encoding: 'utf8' });
    const refused = build();
    expect(refused.status).toBe(1);
    expect(refused.stderr).toMatch(new RegExp(`another launcher \\(pid ${process.pid}\\) is running \`try\``));
    expect(existsSync(path.join(home, 'live.json'))).toBe(false);
    lock.release();
    expect(build().stderr).not.toMatch(/another launcher/);
    expect(lock.holder()).toBeNull();
  });
});
