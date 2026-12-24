import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AUTOSTART_LAUNCHER, decodeLauncher, launcherFor, launcherSlot, pointAutostart, renameRetried } from './live-autostart.mjs';
import { emptyLiveState } from './live-state.mjs';
import { fakeWorld, OTHER, SAME, slot } from './live-switch.fake.mjs';
import { accept, back, start, tryBuild } from './live-switch.mjs';

let root;

/** A launcher as `autostartLauncherScript` writes it: every argument quoted, quotes doubled. */
const launcherOf = (slotDir) =>
  [
    'Set shell = CreateObject("WScript.Shell")',
    'shell.Environment("Process")("ELECTRON_RUN_AS_NODE") = "1"',
    `shell.Run """${slotDir}\\node_modules\\electron\\dist\\electron.exe""" & " " & """${slotDir}\\dist-electron\\packages\\tickets-engine\\src\\service\\service-main.js""" & " " & """--home""" & " " & """C:\\Users\\Jürgen\\.drey-engine""", 0, False`,
    '',
  ].join('\r\n');

/** As `setAutostart` writes it: UTF-16LE with a BOM. */
const utf16 = (text) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);

const launcherFile = () => path.join(root, 'engine', AUTOSTART_LAUNCHER);
const builds = () => path.join(root, 'live', 'builds');
const slotOf = (sha) => path.join(builds(), sha);
const launcherText = () => decodeLauncher(readFileSync(launcherFile())).text;

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'live-autostart-'));
  mkdirSync(path.join(root, 'engine'), { recursive: true });
  slot(root, 'aaaaaaaaa', SAME);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('launcherFor', () => {
  it('replaces the slot folder in every path and nothing else', () => {
    const moved = launcherFor(launcherOf(slotOf('aaaaaaaaa')), builds(), 'bbbbbbbbb');
    expect(moved).toBe(launcherOf(slotOf('bbbbbbbbb')));
    expect(moved).toContain('C:\\Users\\Jürgen\\.drey-engine');
  });

  it('takes a `$` in the path literally', () => {
    const dollar = path.join(root, 'li$&ve', 'builds');
    expect(launcherFor(launcherOf(path.join(dollar, 'aaaaaaaaa')), dollar, 'bbbbbbbbb')).toBe(launcherOf(path.join(dollar, 'bbbbbbbbb')));
  });

  it('leaves a launcher that names no slot of this live home alone (a checkout registered it)', () => {
    const text = launcherOf('E:\\projects\\Drey');
    expect(launcherFor(text, builds(), 'bbbbbbbbb')).toBe(text);
  });
});

describe('start with Windows follows the switches (pointAutostart)', () => {
  it('does nothing while start with Windows is off: no launcher is made', async () => {
    const { deps } = fakeWorld(root);
    deps.home.write({ ...emptyLiveState(), current: 'aaaaaaaaa' });
    await start(deps, {});
    expect(readdirSync(path.join(root, 'engine'))).toEqual([]);
  });

  it('an app-only try leaves it on the current build; accept points it at the new one, back at the old; UTF-16 kept', async () => {
    const { deps } = fakeWorld(root);
    deps.home.write({ ...emptyLiveState(), current: 'aaaaaaaaa' });
    writeFileSync(launcherFile(), utf16(launcherOf(slotOf('aaaaaaaaa'))));
    await start(deps, {});
    slot(root, 'bbbbbbbbb', SAME);
    await tryBuild(deps, { target: 'bbbbbbbbb' });
    expect(launcherText()).toBe(launcherOf(slotOf('aaaaaaaaa')));
    accept(deps);
    expect(readFileSync(launcherFile())).toEqual(utf16(launcherOf(slotOf('bbbbbbbbb'))));
    await back(deps, {});
    expect(launcherText()).toBe(launcherOf(slotOf('aaaaaaaaa')));
    expect(readdirSync(path.join(root, 'engine'))).toEqual([AUTOSTART_LAUNCHER]);
  });

  it('a start of a build that runs already points it too', async () => {
    const { deps } = fakeWorld(root);
    deps.home.write({ ...emptyLiveState(), current: 'aaaaaaaaa' });
    await start(deps, {});
    writeFileSync(launcherFile(), launcherOf(slotOf('zzzzzzzzz')));
    await start(deps, {});
    expect(launcherText()).toBe(launcherOf(slotOf('aaaaaaaaa')));
  });

  it('a launcher it cannot read is logged and the build still starts (ADR-0140 §3)', async () => {
    const { deps, calls } = fakeWorld(root);
    const lines = [];
    deps.log = (line) => lines.push(line);
    mkdirSync(launcherFile());
    deps.home.write({ ...emptyLiveState(), current: 'aaaaaaaaa' });
    await start(deps, {});
    expect(calls.started.map((s) => s.sha)).toEqual(['aaaaaaaaa']);
    expect(lines.some((line) => line.startsWith('start with Windows still names the old build'))).toBe(true);
  });

  it('logs a launcher that names no build of this live home and leaves it', () => {
    const { deps } = fakeWorld(root);
    const lines = [];
    writeFileSync(launcherFile(), launcherOf('E:\\projects\\Drey'));
    expect(pointAutostart({ home: deps.home, engineHome: path.join(root, 'engine'), sha: 'aaaaaaaaa', log: (l) => lines.push(l) })).toBe(false);
    expect(lines).toEqual(['start with Windows names no build of this live home: left as it is']);
  });

  it('says so and changes nothing when the launcher already names the build', () => {
    const { deps } = fakeWorld(root);
    writeFileSync(launcherFile(), launcherOf(slotOf('aaaaaaaaa')));
    expect(pointAutostart({ home: deps.home, engineHome: path.join(root, 'engine'), sha: 'aaaaaaaaa' })).toBe(false);
    expect(pointAutostart({ home: deps.home, engineHome: path.join(root, 'engine'), sha: 'ccccccccc' })).toBe(true);
    expect(launcherSlot({ home: deps.home, engineHome: path.join(root, 'engine') })).toBe('ccccccccc');
  });

  it('retries a rename Windows holds for a moment, and gives up on another error', () => {
    let held = 2;
    const done = [];
    renameRetried('a', 'b', (from, to) => {
      if (held-- > 0) {
        throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      }
      done.push([from, to]);
    });
    expect(done).toEqual([['a', 'b']]);
    expect(() => renameRetried('a', 'b', () => {
      throw Object.assign(new Error('gone'), { code: 'ENOENT' });
    })).toThrow('gone');
  });

  it('keeps the slot the launcher still names when it could not be pointed elsewhere', async () => {
    const { deps } = fakeWorld(root);
    deps.home.write({ ...emptyLiveState(), current: 'aaaaaaaaa' });
    await start(deps, {});
    // Service-changing switches: the service moves with them, so only the launcher could hold the first slot.
    slot(root, 'bbbbbbbbb', OTHER);
    await tryBuild(deps, { target: 'bbbbbbbbb' });
    accept(deps);
    slot(root, 'ccccccccc', SAME);
    await tryBuild(deps, { target: 'ccccccccc' });
    writeFileSync(launcherFile(), launcherOf(slotOf('aaaaaaaaa')));
    // The rewrite fails: a folder stands where its temp file goes.
    mkdirSync(`${launcherFile()}.${process.pid}.tmp`);
    accept(deps);
    expect(deps.home.read().serviceFrom).not.toBe('aaaaaaaaa');
    expect(deps.home.slots()).toContain('aaaaaaaaa');
    expect(launcherText()).toBe(launcherOf(slotOf('aaaaaaaaa')));
  });
});
