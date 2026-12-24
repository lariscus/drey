import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { buildSync } from 'esbuild';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { GuardedNoteWriter, type NoteWriteOutcome } from './guarded-note-writer';
import { NoteHistoryStore } from './note-history-store';
import { NoteLocks } from './note-locks';

/**
 * ADR-0060: a desktop save and a phone's save of one note from the same
 * base, the overlap forced in both orders with a real second process. One side holds the save lock between its
 * check and its replacement; the other must wait, then see the new time and be answered with a conflict — never
 * a silent overwrite. The text it replaced is in the shared File history either way.
 */
const BASE = 'base\n';
const DESK = 'base\nDESKTOP line\n';
const PHONE = 'base\nPHONE line\n';

let world: string;
let child: string;
let vault: string;
let historyRoot: string;
let signals: string;

beforeAll(() => {
  world = fs.mkdtempSync(path.join(tmpdir(), 'drey-save-race-'));
  child = path.join(world, 'child.cjs');
  buildSync({ entryPoints: [path.join(__dirname, 'save-race-child.fake.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: child, logLevel: 'silent' });
});

afterAll(() => {
  fs.rmSync(world, { recursive: true, force: true });
});

beforeEach(() => {
  const round = fs.mkdtempSync(path.join(world, 'round-'));
  vault = path.join(round, 'vault');
  historyRoot = path.join(round, 'history');
  signals = path.join(round, 'signals');
  for (const dir of [vault, historyRoot, signals]) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (file: string): Promise<void> => {
  for (let i = 0; i < 2000 && !fs.existsSync(file); i++) {
    await sleep(5);
  }
  expect(fs.existsSync(file)).toBe(true);
};

function desk(replace: (file: string, text: string) => Promise<void>): { writer: GuardedNoteWriter; history: NoteHistoryStore } {
  const locks = new NoteLocks(path.join(historyRoot, '.locks'));
  const history = new NoteHistoryStore({ root: historyRoot, limits: () => ({ enabled: true, keepDays: 30, maxPerFile: 50 }), replace: (f, t) => fs.promises.writeFile(f, t, 'utf8'), locks });
  return { writer: new GuardedNoteWriter({ locks, history, replace }), history };
}

function phone(file: string, baseMtime: number, mode: 'hold' | 'plain'): { done: Promise<NoteWriteOutcome>; exited: () => boolean } {
  const args = { historyRoot, vaultId: 'va', relPath: 'note.md', file, text: PHONE, baseMtime, mode, signals };
  const proc = spawn(process.execPath, [child, JSON.stringify(args)], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  let out = '';
  let gone = false;
  proc.stdout.on('data', (chunk: Buffer) => (out += chunk.toString('utf8')));
  const done = new Promise<NoteWriteOutcome>((resolve, reject) => {
    proc.on('exit', () => {
      gone = true;
      try {
        resolve(JSON.parse(out.trim()) as NoteWriteOutcome);
      } catch (error) {
        reject(new Error(`child said: ${out}`, { cause: error }));
      }
    });
  });
  return { done, exited: () => gone };
}

async function kept(history: NoteHistoryStore): Promise<(string | null)[]> {
  const entries = await history.list('va', 'note.md');
  return Promise.all(entries.map((entry) => history.read('va', 'note.md', entry.id)));
}

function putBase(): { file: string; base: number } {
  const file = path.join(vault, 'note.md');
  fs.writeFileSync(file, BASE);
  return { file, base: fs.statSync(file).mtimeMs };
}

describe('two processes save one note from the same base at once', () => {
  it('desktop holds the lock between its check and its replace: the phone waits, then gets the conflict', async () => {
    const { file, base } = putBase();
    let other: ReturnType<typeof phone> | null = null;
    const { writer, history } = desk(async (target, text) => {
      other = phone(file, Math.round(base), 'plain');
      await until(path.join(signals, 'started'));
      await sleep(400);
      expect(other.exited()).toBe(false);
      await fs.promises.writeFile(target, text, 'utf8');
    });
    const mine = await writer.write({ file, text: DESK, history: { vaultId: 'va', relPath: 'note.md' }, origin: 'save', baseMtime: base });
    const theirs = await (other as unknown as ReturnType<typeof phone>).done;
    expect(mine.kind).toBe('written');
    expect(theirs).toMatchObject({ kind: 'conflict', text: DESK });
    expect(fs.readFileSync(file, 'utf8')).toBe(DESK);
    expect(await kept(history)).toEqual([BASE]);
  });

  it('phone holds the lock between its check and its replace: the desktop waits, then gets the conflict', async () => {
    const { file, base } = putBase();
    const other = phone(file, Math.round(base), 'hold');
    await until(path.join(signals, 'holding'));
    const { writer, history } = desk((target, text) => fs.promises.writeFile(target, text, 'utf8'));
    let settled = false;
    const mine = writer.write({ file, text: DESK, history: { vaultId: 'va', relPath: 'note.md' }, origin: 'save', baseMtime: base }).finally(() => (settled = true));
    await sleep(400);
    expect(settled).toBe(false);
    fs.writeFileSync(path.join(signals, 'go'), '');
    expect(await other.done).toMatchObject({ kind: 'written' });
    expect(await mine).toMatchObject({ kind: 'conflict', text: PHONE });
    expect(fs.readFileSync(file, 'utf8')).toBe(PHONE);
    expect(await kept(history)).toEqual([BASE]);
  });

  it('an override after the conflict keeps the text it replaces', async () => {
    const { file, base } = putBase();
    const other = phone(file, Math.round(base), 'plain');
    expect(await other.done).toMatchObject({ kind: 'written' });
    const { writer, history } = desk((target, text) => fs.promises.writeFile(target, text, 'utf8'));
    const refused = await writer.write({ file, text: DESK, history: { vaultId: 'va', relPath: 'note.md' }, origin: 'save', baseMtime: base });
    expect(refused).toMatchObject({ kind: 'conflict', text: PHONE });
    const forced = await writer.write({ file, text: DESK, history: { vaultId: 'va', relPath: 'note.md' }, origin: 'conflict' });
    expect(forced.kind).toBe('written');
    expect(await kept(history)).toEqual([PHONE, BASE]);
  });
});
