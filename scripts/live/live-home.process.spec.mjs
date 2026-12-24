import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LiveHome } from './live-home.mjs';

let root;
let home;
let child = null;

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'live-home-'));
  home = new LiveHome(root);
  mkdirSync(path.join(home.slotDir('aaaaaaaaa'), 'dist'), { recursive: true });
  writeFileSync(path.join(home.slotDir('aaaaaaaaa'), 'slot.json'), '{}');
  writeFileSync(path.join(home.slotDir('aaaaaaaaa'), 'dist', 'main.js'), '');
});

afterEach(async () => {
  if (child !== null && child.exitCode === null && child.signalCode === null) {
    const gone = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await gone;
  }
  child = null;
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

/** req-1012: a slot a program still runs from is removed whole or not at all. */
describe('LiveHome.removeSlot with a process inside the slot', () => {
  it('keeps the slot whole while a process works in it, and removes it once that process is gone', { timeout: 20_000 }, async () => {
    const inside = path.join(home.slotDir('aaaaaaaaa'), 'dist');
    child = spawn(process.execPath, ['-e', 'console.log(1); setInterval(() => undefined, 1000)'], { cwd: inside, stdio: ['ignore', 'pipe', 'ignore'] });
    // Not `spawn`: Windows holds the folder only once the program itself runs.
    await new Promise((resolve) => child.stdout.once('data', resolve));
    expect(() => home.removeSlot('aaaaaaaaa')).toThrow();
    expect(home.slots()).toEqual(['aaaaaaaaa']);
    expect(existsSync(path.join(inside, 'main.js'))).toBe(true);
    const gone = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await gone;
    home.removeSlot('aaaaaaaaa');
    expect(home.slots()).toEqual([]);
    expect(existsSync(home.slotDir('aaaaaaaaa'))).toBe(false);
  });
});
