import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gitEnv } from '../../shared/node/git-env';
import { MemoryCommits } from '../../packages/workspace/src/memory/stores/memory-commits';
import { NoteLocks } from '../../packages/workspace/src/note-history/note-locks';
import { memoryGit } from './memory-git';
import { MemoryPlaces } from './memory-places';

let root: string;
let home: string;
const git = (...args: string[]): string => execFileSync('git', args, { cwd: root, encoding: 'utf8', env: gitEnv(), windowsHide: true }).trim();
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'drey-memory-git-'));
  home = mkdtempSync(path.join(tmpdir(), 'drey-memory-home-'));
});
afterEach(() => [root, home].forEach((dir) => rmSync(dir, { recursive: true, force: true, maxRetries: 5 })));

function repository(): void {
  git('init', '-q');
  git('config', 'user.name', 'T');
  git('config', 'user.email', 't@example.invalid');
}

/** A program of its own: it shares only the folders with another one. `waitMs`: how long its writes wait for each other. */
function store(waitMs?: number) {
  const dir = path.join(home, 'locks');
  const locks = new NoteLocks(dir, waitMs === undefined ? {} : { waitMs });
  const alone = <T>(name: string, task: () => Promise<T>): Promise<T> => locks.forName(name, task);
  const said: string[] = [];
  const commits = new MemoryCommits({ git: memoryGit(async () => 'git'), locks: dir, alone, log: (message) => void said.push(message) });
  const project = { id: 'w1', name: 'Cookbook', folder: root, vaultId: 'v1', right: 'open' as const };
  const places = new MemoryPlaces({ root: () => null, project: () => project, alone, now: () => new Date('2026-12-28T10:00:00Z'), commits });
  return { said, memory: places.of(project)[0]!.store };
}

describe("a project's memory in a repository", () => {
  it('makes each change one commit of the memory alone; what he staged stays staged', async () => {
    repository();
    writeFileSync(path.join(root, 'mine.txt'), 'staged');
    git('add', 'mine.txt');
    const { memory } = store();
    const { item } = await memory.keep('Messwerte liegen als CSV-Datei je Tag.', 'said');
    await memory.remove(item.id, 'deleted');
    expect(git('log', '--format=%s').split('\n')).toEqual([`Workspace memory: delete ${item.id}`, `Workspace memory: store ${item.id}`]);
    expect(git('show', '--name-only', '--format=', 'HEAD~1').split('\n').every((name) => name.startsWith('.drey/memory/'))).toBe(true);
    expect(git('status', '--porcelain')).toBe('A  mine.txt');
  });

  it('a hook that runs for long holds up no save, and commits that meet leave a clean history', async () => {
    repository();
    writeFileSync(path.join(root, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\nsleep 2\n', { mode: 0o755 });
    const programs = [store(1_000), store(1_000), store(1_000)];
    await Promise.all(programs.map(({ memory }, i) => memory.keep(`Sentence number ${i} stands.`, 'said')));
    expect(programs.flatMap(({ said }) => said)).toEqual([]);
    expect(await programs[0]!.memory.list()).toHaveLength(3);
    expect(git('status', '--porcelain')).toBe('');
    const touched = git('log', '--name-only', '--format=').split('\n').filter((name) => name !== '');
    expect(touched.filter((name) => !/^\.drey\/memory\/[\w-]+\.md$/.test(name))).toEqual([]);
  }, 60_000);

  it('keeps the files where there is no repository, and where git refuses, which the log says', async () => {
    const plain = store();
    await plain.memory.keep('Erstens gilt das hier.', 'said');
    expect(plain.said).toEqual([]);
    git('init', '-q');
    mkdirSync(path.join(root, '.git', 'index.lock'));
    const refused = store();
    await refused.memory.keep('Zweitens gilt das auch.', 'said');
    expect(refused.said).toHaveLength(1);
    expect(await refused.memory.list()).toHaveLength(2);
  });
});
