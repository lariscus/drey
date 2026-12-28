import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gitEnv } from '../../shared/node/git-env';
import { MemoryCommits } from './memory-commits';
import { MemoryPlaces } from './memory-places';

let root: string;
const git = (...args: string[]): string => execFileSync('git', args, { cwd: root, encoding: 'utf8', env: gitEnv(), windowsHide: true }).trim();
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'drey-memory-git-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

function store() {
  const said: string[] = [];
  const commits = new MemoryCommits(async () => 'git', (message) => said.push(message));
  const project = { id: 'w1', name: 'Cookbook', folder: root, vaultId: 'v1', right: 'open' as const };
  const places = new MemoryPlaces({ root: () => null, project: () => project, alone: (_name, task) => task(), now: () => new Date('2026-12-28T10:00:00Z'), commits });
  return { said, memory: places.of(project)[0]!.store };
}

describe("a project's memory in a repository", () => {
  it('makes each change one commit of the memory alone; what he staged stays staged', async () => {
    git('init', '-q');
    git('config', 'user.name', 'T');
    git('config', 'user.email', 't@example.invalid');
    writeFileSync(path.join(root, 'mine.txt'), 'staged');
    git('add', 'mine.txt');
    const { memory } = store();
    const { item } = await memory.keep('Messwerte liegen als CSV-Datei je Tag.', 'said');
    await memory.remove(item.id, 'deleted');
    expect(git('log', '--format=%s').split('\n')).toEqual([`Workspace memory: delete ${item.id}`, `Workspace memory: store ${item.id}`]);
    expect(git('show', '--name-only', '--format=', 'HEAD~1').split('\n').every((name) => name.startsWith('.drey/memory/'))).toBe(true);
    expect(git('status', '--porcelain')).toBe('A  mine.txt');
  });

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
