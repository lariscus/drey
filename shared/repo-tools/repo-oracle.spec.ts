import { describe, expect, it } from 'vitest';
import { RepoTools } from './repo-tools';
import type { GitResult, RepoHost, RepoRef } from './types';

/** No answer of a search may tell whether its words stand in what is closed: each pair below differs only there. */
const REPO: RepoRef = { name: 'game', root: 'C:/game', access: { source: 'game', pia: { default: 'open', folders: { 'game/private': 'none' } } } };

interface Repository {
  readonly files: readonly string[];
  /** What git finds. */
  readonly log?: readonly (readonly [subject: string, ...files: readonly string[]])[];
  readonly lines?: readonly string[];
  readonly linked?: string;
}

function run(repository: Repository, name: string, args: Record<string, unknown>): Promise<string> {
  const git = (asked: readonly string[]): GitResult => {
    if (asked.includes('ls-files')) {
      return { code: 0, stdout: repository.files.join('\0'), stderr: '' };
    }
    if (asked.includes('grep')) {
      return { code: 0, stdout: (repository.lines ?? []).join('\n'), stderr: '' };
    }
    const skipped = asked.some((arg) => arg.startsWith('--skip='));
    return { code: 0, stdout: skipped ? '' : (repository.log ?? []).map(([subject, ...files]) => `\x1eabc\t2026-12-10\tOwner\t${subject}\n\n${files.join('\n')}\n`).join(''), stderr: '' };
  };
  const host: RepoHost = {
    git: (_root, asked) => Promise.resolve(git(asked)),
    stat: (file) => Promise.resolve({ size: 1, file: true, links: file.endsWith(repository.linked ?? '?') ? 2 : 1 }),
    realpath: (file) => Promise.resolve(file),
    readHead: () => Promise.resolve(new Uint8Array()),
  };
  return new RepoTools(host).run(name, JSON.stringify(args), [REPO]);
}

const FILES = ['src/a.ts', 'private/plan.md'];

describe('a search says nothing about what is closed', () => {
  it('git_log: a word only closed commits hold reads like a word no commit holds', async () => {
    const query = { query: 'acquisition' };
    const none = await run({ files: FILES, log: [] }, 'git_log', query);
    expect(none).toContain('No commits in game with "acquisition" in the message.');
    expect(await run({ files: FILES, log: [['the acquisition', 'private/plan.md']] }, 'git_log', query)).toBe(none);
    expect(await run({ files: FILES, log: [['the acquisition', 'private/plan.md', 'src/a.ts']] }, 'git_log', query)).toBe(none);
  });

  it('git_log: an open commit is found with the same words around it, closed ones beside it or not', async () => {
    const open = ['acquisition of assets', 'src/a.ts'] as const;
    const alone = await run({ files: FILES, log: [open] }, 'git_log', { query: 'acquisition' });
    expect(alone).toContain('acquisition of assets');
    expect(await run({ files: FILES, log: [open, ['the acquisition', 'private/plan.md']] }, 'git_log', { query: 'acquisition' })).toBe(alone);
  });

  it('repo_grep: the closed folders are named whether or not the words stand in them', async () => {
    const none = await run({ files: FILES, lines: [] }, 'repo_grep', { query: 'salary' });
    expect(none).toContain('private/');
    expect(await run({ files: FILES, lines: ['private/plan.md:3:salary'] }, 'repo_grep', { query: 'salary' })).toBe(none);
  });

  it('repo_grep: a file with a second name on disk is left out without a word on whether it matched', async () => {
    const none = await run({ files: FILES, lines: [], linked: 'src/a.ts' }, 'repo_grep', { query: 'salary' });
    expect(await run({ files: FILES, lines: ['src/a.ts:1:salary'], linked: 'src/a.ts' }, 'repo_grep', { query: 'salary' })).toBe(none);
  });

  it('repo_list: a glob that fits only closed files reads like one that fits none', async () => {
    const answers = await Promise.all(['plan.*', 'nothing.*'].map(async (glob) => (await run({ files: FILES }, 'repo_list', { glob: `**/${glob}` })).replace(glob, 'X')));
    expect(answers[0]).toBe(answers[1]);
  });
});
