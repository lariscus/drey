import { describe, expect, it } from 'vitest';
import { RepoTools } from './repo-tools';
import type { RepoHost, RepoRef } from './types';

/**
 * Which folders with text from others a call showed something of (ADR-0152), and what a folder link lets git see.
 * `docs/link` leads into `mails/`, `docs/secret` into `private/`, `docs/out` out of the repository.
 */
const ROOT = 'C:/game';
const MARKED: RepoRef = { name: 'game', root: ROOT, foreign: { source: 'at', pia: { default: 'ask', folders: { 'at/mails': 'local', 'at/other': 'local' } } } };
const GATED: RepoRef = { name: 'game', root: ROOT, access: { source: 'game', pia: { default: 'open', folders: { 'game/private': 'none' } } }, private: true };
const LINKS: Record<string, string> = { 'docs/link': 'mails', 'docs/secret': 'private', 'docs/out': '../elsewhere' };

const commit = (...files: readonly string[]): string => `\x1eabc1234\t2026-12-10\tOwner\tSubject\n\n${files.join('\n')}\n`;

function tools(paths: readonly string[], log = ''): RepoTools {
  const real = (abs: string): string => {
    const link = Object.keys(LINKS).find((one) => abs === `${ROOT}/${one}` || abs.startsWith(`${ROOT}/${one}/`));
    return link === undefined ? abs : abs.replace(`${ROOT}/${link}`, `${ROOT}/${LINKS[link]}`).replace('/game/..', '');
  };
  const host: RepoHost = {
    git: async (_root, args) => ({ code: 0, stderr: '', stdout: args.includes('log') ? log : args.includes('grep') ? paths.map((path) => `${path}:1:word of ${path}`).join('\n') : paths.join('\0') }),
    stat: async () => ({ size: 4, file: true }),
    realpath: async (abs) => real(abs),
    readHead: async () => new TextEncoder().encode('text'),
  };
  return new RepoTools(host);
}

const foreign = async (paths: readonly string[], name: string, args: object, log?: string): Promise<readonly string[] | undefined> =>
  (await tools(paths, log).runResult(name, JSON.stringify(args), [MARKED])).foreign;

describe('text from others in a repository', () => {
  it('is counted by the file a read names and by where a link of it leads', async () => {
    expect(await foreign([], 'repo_read', { path: 'mails/m.md' })).toEqual(['game/mails']);
    expect(await foreign([], 'repo_read', { path: 'docs/link/m.md' })).toEqual(['game/mails']);
    expect(await foreign([], 'repo_read', { path: 'src/a.ts' })).toBeUndefined();
  });

  it.each(['repo_list', 'repo_grep'])('is counted by what %s shows', async (tool) => {
    const args = { query: 'word' };
    expect(await foreign(['src/a.ts'], tool, args)).toBeUndefined();
    expect(await foreign(['src/a.ts', 'mails/m.md'], tool, args)).toEqual(['game/mails']);
    expect(await foreign(['docs/link/m.md'], tool, args)).toEqual(['game/mails']);
  });

  it('is counted by the files of the commits shown, and as the whole repository where they are not known', async () => {
    expect(await foreign([], 'git_log', {}, commit('src/a.ts'))).toBeUndefined();
    expect(await foreign([], 'git_log', {}, commit('src/a.ts', 'mails/m.md'))).toEqual(['game/mails']);
    expect(await foreign([], 'git_log', {}, commit('src/a.ts', '"mails/\\303\\244.md"'))).toEqual(['game/mails', 'game/other']);
  });
});

it('says where the files lie its subjects speak of, but not of a subject that is left out', async () => {
  const log = `${commit('src/a.ts', 'top.md')}${commit('docs/b.md', 'private/k.md')}`;
  expect((await tools([], log).runResult('git_log', '{}', [GATED])).folders).toEqual(['src', '']);
  expect((await tools([], commit('"m\\303.md"')).runResult('git_log', '{}', [MARKED])).folders).toBeUndefined();
});

describe('a folder link inside a repository', () => {
  it.each(['repo_list', 'repo_grep'])('shows nothing of a closed folder or of a place outside through %s', async (tool) => {
    const { text, vault } = await tools(['src/a.ts', 'docs/secret/k.md', 'docs/out/o.md']).runResult(tool, '{"query":"word"}', [{ ...GATED, vaultId: 'v7' }]);
    expect(vault).toBe('v7');
    expect(text).toContain('src/a.ts');
    expect(text).not.toMatch(/docs\/(secret|out)/);
  });
});
