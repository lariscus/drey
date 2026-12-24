import { describe, expect, it } from 'vitest';
import { RepoTools } from './repo-tools';
import type { GitResult, RepoHost, RepoRef } from './types';

/**
 * req-817 — the repository tools take their source's rule from the same decision as the vault tools: the
 * repository `game` is released, its `private/` excluded and its `drafts/` on the *Private* list (a reader without the flag).
 */
const ROOT = 'C:/work/game';
const GATED: RepoRef = {
  name: 'game',
  root: ROOT,
  access: { source: 'game', pia: { default: 'ask', sources: { game: 'open' }, folders: { 'game/private': 'none', 'game/drafts': 'local' } } },
  private: true,
};
const FILES: Record<string, string> = {
  [`${ROOT}/src/a.ts`]: 'export const a = 1;',
  [`${ROOT}/private/k.ts`]: 'export const hidden = 1;',
  [`${ROOT}/drafts/d.ts`]: 'export const d = 1;',
  [`${ROOT}/src/link.ts`]: 'x',
};
/** `src/link.ts` points into `private/`. */
const LINKS: Record<string, string> = { [`${ROOT}/src/link.ts`]: `${ROOT}/private/k.ts` };

const HISTORY: readonly (readonly [subject: string, ...files: readonly string[]])[] = [
  ...Array.from({ length: 60 }, (_, i): [string, string] => [`Closed ${i}`, i % 2 === 0 ? 'private/k.ts' : 'drafts/d.ts']),
  ['A commit', 'src/a.ts'],
  ['Both', 'private/k.ts', 'src/a.ts'],
  ['A secret with it', 'src/a.ts', '.env'],
  ['A picture with it', 'src/a.ts', 'src/logo.png'],
  ['Only a picture', 'src/logo.png'],
  ['Only a secret', '.env'],
];

/** `git log` over {@link HISTORY}, as the tool asks for it. */
function log(args: readonly string[]): string {
  const number = (flag: RegExp): number => Number(args.find((arg) => flag.test(arg))?.replace(flag, '') ?? 0);
  const from = number(/^--skip=/);
  return HISTORY.slice(from, from + number(/^-n/)).map(([subject, ...files]) => `\x1eabc1234\t2026-12-10\tOwner\t${subject}\n\n${files.join('\n')}\n`).join('');
}

const GIT_ASKED: (readonly string[])[] = [];

function host(): RepoHost {
  const git = (args: readonly string[]): GitResult => {
    GIT_ASKED.push(args);
    if (args.includes('ls-files')) {
      return { code: 0, stdout: ['src/a.ts', 'private/k.ts', 'drafts/d.ts'].join('\0'), stderr: '' };
    }
    if (args.includes('grep')) {
      return { code: 0, stdout: ['src/a.ts:1:export const a = 1;', 'private/k.ts:1:export const hidden = 1;', 'drafts/d.ts:1:export const d = 1;'].join('\n'), stderr: '' };
    }
    return { code: 0, stdout: log(args), stderr: '' };
  };
  return {
    git: (_root, args) => Promise.resolve(git(args)),
    stat: (abs) => Promise.resolve(abs in FILES ? { size: FILES[abs]!.length, file: true } : null),
    realpath: (abs) => (abs in LINKS ? Promise.resolve(LINKS[abs]!) : abs in FILES || abs === ROOT ? Promise.resolve(abs) : Promise.reject(new Error('ENOENT'))),
    readHead: (abs, max) => Promise.resolve(new TextEncoder().encode(FILES[abs] ?? '').slice(0, max)),
  };
}

const run = (name: string, args: Record<string, unknown>, repo: RepoRef = GATED): Promise<string> => new RepoTools(host()).run(name, JSON.stringify(args), [repo]);

describe('the repository tools behind the gate (req-817)', () => {
  it('lists released files only and names the folders held back', async () => {
    const text = await run('repo_list', {});
    expect(text).toContain('src/a.ts');
    expect(text).not.toMatch(/k\.ts|d\.ts/);
    expect(text).not.toContain('Not allowed yet');
    expect(text).toContain('Denied — do not read, do not ask: drafts/, private/');
  });

  it('greps released files only', async () => {
    const text = await run('repo_grep', { query: 'export' });
    expect(text).toContain('src/a.ts:1');
    expect(text).not.toMatch(/hidden = 1|d = 1/);
  });

  it('refuses a read in an excluded folder, in a Private one for a reader without the flag, and through a link into one', async () => {
    expect(await run('repo_read', { path: 'private/k.ts' })).toMatch(/^Error: "private\/" in "game" is denied for you/);
    expect(await run('repo_read', { path: 'Private/k.ts' })).toMatch(/is denied for you/);
    expect(await run('repo_read', { path: 'drafts/d.ts' })).toMatch(/^Error: "drafts\/" in "game" is private:/);
    expect(await run('repo_read', { path: 'src/link.ts' })).toMatch(/is denied for you/);
    expect(await run('repo_read', { path: 'src/a.ts' })).toContain('export const a = 1;');
  });

  it('refuses a listing, a search and the history of an excluded folder as a whole', async () => {
    expect(await run('repo_list', { path: 'private' })).toMatch(/^Error: "private\/" in "game" is denied/);
    expect(await run('repo_grep', { query: 'x', path: 'private' })).toMatch(/is denied/);
    expect(await run('git_log', { path: 'private' })).toMatch(/is denied/);
    expect(await run('git_log', { path: 'src' })).toContain('A commit');
  });

  it('leaves the subjects of commits out that touch only closed folders or files never read, and says so', async () => {
    const text = await run('git_log', {});
    expect(text).toContain('A commit');
    expect(text).toContain('A picture with it');
    expect(text).toContain('Only a picture');
    expect(text).not.toMatch(/Closed \d|Only a secret/);
    expect(text).toContain('left out');
    const trusted: RepoRef = { ...GATED, access: { source: 'game', pia: { default: 'open', folders: { 'game/private': 'none' } } } };
    expect(await run('git_log', {}, trusted)).toMatch(/Closed 1\b/);
  });

  it('names a commit that touches open and closed files by hash and date only, and finds it by no word of its subject', async () => {
    const text = await run('git_log', {});
    expect(text).not.toMatch(/Both|A secret with it/);
    expect(text.match(/abc1234 {2}2026-12-10 {2}Owner {2}\[subject left out: it also touches files closed to you\]/g)).toHaveLength(2);
    expect(await run('git_log', { query: 'both' })).not.toContain('[subject left out');
    // git names only the files of the path asked for unless it is told to name them all
    expect(GIT_ASKED.at(-1)).toContain('--full-diff');
  });

  it('leaves a repository without a right as it was', async () => {
    const plain: RepoRef = { name: 'game', root: ROOT };
    expect(await run('repo_read', { path: 'private/k.ts' }, plain)).toContain('export const hidden = 1;');
    expect(await run('repo_list', {}, plain)).toContain('private/k.ts');
  });

  it('says a call let through on a repository that holds a Private folder came from Private; an error does not', async () => {
    const tools = new RepoTools(host());
    expect((await tools.runResult('repo_read', JSON.stringify({ path: 'src/a.ts' }), [GATED])).private).toBe(true);
    expect((await tools.runResult('repo_read', JSON.stringify({ path: 'private/k.ts' }), [GATED])).private).toBeUndefined();
    expect((await tools.runResult('repo_read', JSON.stringify({ path: 'src/a.ts' }), [{ name: GATED.name, root: GATED.root, ...(GATED.access === undefined ? {} : { access: GATED.access }) }])).private).toBeUndefined();
  });
});
