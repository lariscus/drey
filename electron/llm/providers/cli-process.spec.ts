import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { RunningClis, isOnPath, missingCli } from './cli-process';

let dir: string;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'drey-cli-'))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('isOnPath', () => {
  it('finds a program by the endings the system runs, under any spelling of the variable', () => {
    writeFileSync(join(dir, 'tool.CMD'), '');
    expect(isOnPath('tool', { Path: `C:\\nowhere;"${dir}"`, PATHEXT: '.EXE;.CMD' })).toBe(true);
    expect(isOnPath('tool', { PATH: dir, PATHEXT: '.EXE' })).toBe(false);
  });

  it('takes neither a folder nor a file without an ending for a program', () => {
    mkdirSync(join(dir, 'tool.EXE'));
    writeFileSync(join(dir, 'tool'), '');
    expect(isOnPath('tool', { PATH: dir, PATHEXT: '.EXE' })).toBe(false);
  });
});

describe('missingCli', () => {
  it('names a program that is not there on both systems, and stays quiet for one that failed otherwise', () => {
    expect(missingCli('drey-no-such-cli', {}, true)).toMatch(/not found/);
    expect(missingCli('drey-no-such-cli', { code: 'ENOENT' }, false)).toMatch(/not found/);
    expect(missingCli('drey-no-such-cli', {}, false)).toBeNull();
  });
});

describe('RunningClis', () => {
  const child = (pid: number): ChildProcess => Object.assign(new EventEmitter(), { pid, exitCode: null, signalCode: null, kill: () => true }) as unknown as ChildProcess;

  it('silences each running CLI before it ends it, and leaves alone one that has closed', () => {
    const order: string[] = [];
    const clis = new RunningClis();
    const gone = child(1);
    clis.add(gone, () => order.push('silence 1'));
    clis.add(child(2), () => order.push('silence 2'));
    gone.emit('close', 0);
    clis.endAll({ windows: true, taskkill: (args) => order.push(args.join(' ')), kill: vi.fn() });
    clis.endAll({ windows: true, taskkill: (args) => order.push(args.join(' ')), kill: vi.fn() });
    expect(order).toEqual(['silence 2', '/pid 2 /T /F']);
  });
});
