import { describe, expect, it } from 'vitest';
import { RepoTools } from './repo-tools';
import type { GitResult, RepoHost, RepoRef } from './types';

/** What git printed is cut off at the host's limit: the host says so, and no answer takes the part for the whole. */
const REPO: RepoRef = { name: 'game', root: 'C:/game', access: { source: 'game', pia: { default: 'open', folders: { 'game/private': 'none' } } } };
const CUT = 400;

type Commit = readonly [subject: string, ...files: readonly string[]];
const many = Array.from({ length: 60 }, (_, i) => `src/file-${i}.ts`);

/** `git log`, cut off after {@link CUT} characters. */
function log(history: readonly Commit[], args: readonly string[]): GitResult {
  const number = (flag: RegExp): number => Number(args.find((arg) => flag.test(arg))?.replace(flag, '') ?? 0);
  const from = number(/^--skip=/);
  const all = history.slice(from, from + number(/^-n/)).map(([subject, ...files], i) => `\x1eabc${from + i}\t2026-12-10\tOwner\t${subject}\n\n${files.join('\n')}\n`).join('');
  return { code: 0, stdout: all.slice(0, CUT), stderr: '', ...(all.length > CUT ? { cut: true as const } : {}) };
}

function run(git: (args: readonly string[]) => GitResult, name: string, args: Record<string, unknown>, repo = REPO): Promise<string> {
  const host: RepoHost = {
    git: (_root, asked) => Promise.resolve(git(asked)),
    stat: () => Promise.resolve({ size: 1, file: true }),
    realpath: (file) => Promise.resolve(file),
    readHead: () => Promise.resolve(new Uint8Array()),
  };
  return new RepoTools(host).run(name, JSON.stringify(args), [repo]);
}

describe('git output that was cut off', () => {
  it('judges a commit whose files were not all seen as one that touches closed files, and goes on after it', async () => {
    const history: Commit[] = [['Newest', 'src/a.ts'], ['Everything at once', ...many, 'private/plan.md'], ['Older', 'src/b.ts'], ['Oldest', 'src/c.ts']];
    const text = await run((args) => log(history, args), 'git_log', {});
    expect(text).toContain('Newest');
    expect(text).not.toContain('Everything at once');
    expect(text).toContain('abc1  2026-12-10  Owner  [subject left out');
    expect(text).toContain('Older');
    expect(text).toContain('Oldest');
    expect(await run((args) => log(history, args), 'git_log', { query: 'everything' })).not.toContain('abc1');
  });

  it('says so when it stops before the end of the history', async () => {
    const history: Commit[] = Array.from({ length: 30 }, (_, i): Commit => [`Big ${i}`, ...many]);
    expect(await run((args) => log(history, args), 'git_log', {})).toContain('[older commits are not shown');
    expect(await run((args) => log([['One', 'src/a.ts']], args), 'git_log', {})).not.toContain('older commits');
  });

  it('says so of a listing and a search, and shows no half name', async () => {
    const listed = await run(() => ({ code: 0, stdout: 'src/a.ts\0src/b.ts\0src/half', stderr: '', cut: true }), 'repo_list', {});
    expect(listed).toContain('src/b.ts');
    expect(listed).not.toContain('src/half');
    expect(listed).toMatch(/cut/);
    const found = await run((args) => (args.includes('grep') ? { code: 0, stdout: 'src/a.ts:1:word\nsrc/b.ts:12:wo', stderr: '', cut: true } : { code: 0, stdout: 'src/a.ts', stderr: '' }), 'repo_grep', { query: 'wo' });
    expect(found).toContain('src/a.ts:1: word');
    expect(found).not.toContain('src/b.ts');
    expect(found).toMatch(/cut/);
  });
});
