import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { canonicalPath, lockNameOf } from './lock-identity';
import { NoteLockUnavailableError } from './note-lock-unavailable';
import { NoteLocks } from './note-locks';

/**
 * The save lock (ADR-0060) on real temp folders: one holder per
 * note at a time in one process, a lock taken once per turn and never twice by
 * its own holder, a stale lock broken, an unavailable one refused in bounded
 * time, and one name for one file however it is spelled.
 */
let base: string;
let lockDir: string;

beforeEach(() => {
  base = fs.mkdtempSync(path.join(tmpdir(), 'drey-locks-'));
  lockDir = path.join(base, 'history', '.locks');
});

afterEach(() => {
  fs.rmSync(base, { recursive: true, force: true });
});

const lockFiles = (): string[] => (fs.existsSync(lockDir) ? fs.readdirSync(lockDir) : []);
const lockFileOf = async (file: string): Promise<string> => path.join(lockDir, `${lockNameOf(`file:${await canonicalPath(file)}`)}.lock`);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('NoteLocks in one process', () => {
  it('runs the callers of one note one after the other, the lock file there once per turn', async () => {
    const locks = new NoteLocks(lockDir);
    const note = path.join(base, 'vault', 'a.md');
    let inside = 0;
    let most = 0;
    const seen: number[] = [];
    const turn = async (): Promise<void> => {
      inside++;
      most = Math.max(most, inside);
      seen.push(lockFiles().length);
      await sleep(15);
      inside--;
    };
    await Promise.all([locks.forFile(note, turn), locks.forFile(note, turn), locks.forFile(note, turn)]);
    expect(most).toBe(1);
    expect(seen).toEqual([1, 1, 1]);
    expect(lockFiles()).toEqual([]);
  });

  it('lets two different notes run at once', async () => {
    const locks = new NoteLocks(lockDir);
    let inside = 0;
    let most = 0;
    const turn = async (): Promise<void> => {
      inside++;
      most = Math.max(most, inside);
      await sleep(20);
      inside--;
    };
    await Promise.all([locks.forFile(path.join(base, 'a.md'), turn), locks.forFile(path.join(base, 'b.md'), turn)]);
    expect(most).toBe(2);
  });

  it('never takes a lock twice: a call inside its own holder runs at once instead of waiting for itself', async () => {
    const locks = new NoteLocks(lockDir, { waitMs: 200 });
    const note = path.join(base, 'a.md');
    // The same file spelled another way: in another case where the file system ignores it, else through `./`.
    const respelled = process.platform === 'win32' || process.platform === 'darwin' ? note.toUpperCase() : `${base}/./a.md`;
    const nested = await locks.forFile(note, () => locks.forFile(respelled, async () => lockFiles().length));
    expect(nested).toBe(1);
  });

  it('releases the lock when the task throws', async () => {
    const locks = new NoteLocks(lockDir);
    const note = path.join(base, 'a.md');
    await expect(locks.forFile(note, () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect(lockFiles()).toEqual([]);
    expect(await locks.forFile(note, async () => 'again')).toBe('again');
  });
});

describe('a lock another process left', () => {
  const plant = async (file: string, holder: object): Promise<void> => {
    fs.mkdirSync(lockDir, { recursive: true });
    fs.writeFileSync(await lockFileOf(file), JSON.stringify(holder));
  };

  it('breaks the lock of a holder that no longer runs', async () => {
    const note = path.join(base, 'a.md');
    await plant(note, { pid: 999_999, host: hostname(), at: Date.now(), token: 'crashed' });
    const locks = new NoteLocks(lockDir, { waitMs: 500, alive: () => false });
    expect(await locks.forFile(note, async () => 'written')).toBe('written');
  });

  it('breaks a lock older than the stale age even when its pid runs (a reused pid, a hung holder)', async () => {
    const note = path.join(base, 'a.md');
    await plant(note, { pid: process.pid, host: 'elsewhere', at: Date.now() - 60_000, token: 'old' });
    const locks = new NoteLocks(lockDir, { waitMs: 500, staleMs: 30_000 });
    expect(await locks.forFile(note, async () => 'written')).toBe('written');
  });

  it('refuses in bounded time while a live holder keeps it, and runs nothing', async () => {
    const note = path.join(base, 'a.md');
    await plant(note, { pid: process.pid, host: hostname(), at: Date.now(), token: 'live' });
    const locks = new NoteLocks(lockDir, { waitMs: 150, alive: () => true });
    let ran = false;
    const started = Date.now();
    const error = await locks.forFile(note, async () => { ran = true; }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NoteLockUnavailableError);
    expect((error as NoteLockUnavailableError).reason).toBe('held');
    expect(ran).toBe(false);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('refuses at once when the lock folder cannot be made', async () => {
    fs.mkdirSync(path.join(base, 'history'), { recursive: true });
    fs.writeFileSync(lockDir, 'a file where the folder should be');
    const locks = new NoteLocks(lockDir, { waitMs: 5_000 });
    const started = Date.now();
    const error = await locks.forFile(path.join(base, 'a.md'), async () => 'never').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NoteLockUnavailableError);
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});

describe('one name per file', () => {
  it('folds case on a case-insensitive file system and appends what does not exist yet', async () => {
    fs.mkdirSync(path.join(base, 'Vault', 'Topics'), { recursive: true });
    const one = await canonicalPath(path.join(base, 'Vault', 'Topics', 'New Note.md'));
    const two = await canonicalPath(path.join(base, 'vault', 'topics', 'new note.md'));
    if (process.platform === 'win32' || process.platform === 'darwin') {
      expect(one).toBe(two);
    }
    expect(one.toLowerCase().endsWith(path.join('topics', 'new note.md').toLowerCase())).toBe(true);
  });

  it('reaches the same name through a junction or link to the vault', async () => {
    const real = path.join(base, 'real-vault');
    fs.mkdirSync(real, { recursive: true });
    fs.writeFileSync(path.join(real, 'a.md'), 'x');
    const link = path.join(base, 'linked-vault');
    fs.symlinkSync(real, link, process.platform === 'win32' ? 'junction' : 'dir');
    expect(await canonicalPath(path.join(link, 'a.md'))).toBe(await canonicalPath(path.join(real, 'a.md')));
    expect(await canonicalPath(path.join(link, 'not-yet.md'))).toBe(await canonicalPath(path.join(real, 'not-yet.md')));
  });

  it.runIf(process.platform === 'win32')('reaches the same name through an 8.3 short name where the volume has them', async () => {
    const long = path.join(base, 'A long folder name');
    fs.mkdirSync(long);
    const short = spawnSync('cmd', ['/d', '/s', '/c', `"for %I in ("${long}") do @echo %~sI"`], { encoding: 'utf8', windowsVerbatimArguments: true }).stdout.trim();
    if (short.toLowerCase() === long.toLowerCase()) {
      return; // 8.3 names are off on this volume
    }
    expect(await canonicalPath(path.join(short, 'a.md'))).toBe(await canonicalPath(path.join(long, 'a.md')));
  });
});
