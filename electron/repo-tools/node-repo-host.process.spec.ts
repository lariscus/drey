import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RepoTools, type RepoRef } from '../../shared/repo-tools';
import { NodeRepoHost } from './node-repo-host';

/** req-611: the repository tools over a real repository and the installed git — and nothing written. */
describe('NodeRepoHost + RepoTools (req-611)', () => {
  let dir = '';
  const git = (...args: string[]): string => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', windowsHide: true });
  const tools = new RepoTools(new NodeRepoHost(() => Promise.resolve('git')));
  const repos = (): { name: string; root: string }[] => [{ name: 'game', root: dir.replace(/\\/g, '/') }];
  const call = (name: string, args: Record<string, unknown>): Promise<string> => tools.run(name, JSON.stringify(args), repos());

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-repo-tools-'));
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.invalid');
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'src', 'nuts.ts'), 'export const NUT_SPEED = 3;\nexport function throwNut(): void {}\n');
    fs.writeFileSync(path.join(dir, '.env'), 'API_KEY=do-not-read\n');
    fs.writeFileSync(path.join(dir, '.gitignore'), 'dist/\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'Add the nut thrower');
    fs.mkdirSync(path.join(dir, 'dist'));
    fs.writeFileSync(path.join(dir, 'dist', 'out.js'), 'NUT_SPEED');
    fs.writeFileSync(path.join(dir, 'src', 'new.ts'), 'const NUT_SPEED_NEW = 4;\n');
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('lists tracked and new files, never ignored or denied ones', async () => {
    const out = await call('repo_list', {});
    expect(out).toContain('src/nuts.ts');
    expect(out).toContain('src/new.ts');
    expect(out).not.toContain('dist/out.js');
    expect(out).not.toContain('.env');
  });

  it('searches tracked and new files, never the secret', async () => {
    const out = await call('repo_grep', { query: 'nut_speed' });
    expect(out).toContain('src/nuts.ts:1: export const NUT_SPEED = 3;');
    expect(out).toContain('src/new.ts:1:');
    expect(out).not.toContain('dist/');
    expect(await call('repo_grep', { query: 'do-not-read' })).not.toContain('API_KEY');
  });

  it('reads a file and the history; refuses the secret', async () => {
    expect(await call('repo_read', { path: 'src/nuts.ts' })).toContain('2  export function throwNut(): void {}');
    expect(await call('git_log', { path: 'src/nuts.ts' })).toContain('Add the nut thrower');
    expect(await call('repo_read', { path: '.env' })).toMatch(/^Error: .env is not read/);
  });

  it('leaves commits out of the history that touch only folders closed to the reader, merges and a folder of the repository included', async () => {
    const commit = (file: string, subject: string): void => {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.appendFileSync(path.join(dir, file), `${subject}\n`);
      git('add', '-f', file);
      git('commit', '-q', '-m', subject);
    };
    commit('src/open.ts', 'An open change');
    commit('private/plan.md', 'A closed change');
    git('checkout', '-q', '-b', 'side', 'HEAD~1');
    commit('private/side.md', 'A closed side change');
    git('checkout', '-q', 'main');
    git('merge', '-q', '--no-ff', '-m', 'Merge the closed side', 'side');
    const gated: RepoRef = { ...repos()[0]!, access: { source: 'game', pia: { default: 'open', folders: { 'game/private': 'none' } } } };
    const log = (repo: RepoRef): Promise<string> => tools.run('git_log', '{}', [repo]);
    const out = await log(gated);
    expect(out).toContain('An open change');
    // The first commit holds the .env too, so it shows without its subject.
    expect(out).not.toContain('Add the nut thrower');
    expect(out.match(/subject left out/g)).toHaveLength(1);
    expect(out).not.toMatch(/closed (side )?change|Merge the closed/i);
    expect(await call('git_log', {})).toContain('A closed change');
    // One commit over both: asked by the open folder's path too, its subject stays out.
    fs.appendFileSync(path.join(dir, 'src/open.ts'), 'more\n');
    commit('private/plan.md', 'Before both');
    fs.appendFileSync(path.join(dir, 'src/open.ts'), 'again\n');
    git('add', 'src/open.ts');
    commit('private/plan.md', 'Both at once');
    const inSrc = await tools.run('git_log', '{"path":"src"}', [gated]);
    expect(inSrc).toContain('An open change');
    expect(inSrc).toContain('subject left out');
    expect(inSrc).not.toContain('Both at once');
    // A source that is a folder of the repository: its own paths are judged, not those from the top.
    expect(await log({ name: 'game', root: `${gated.root}/src`, access: { source: 'game', pia: { default: 'open', folders: { 'game/src': 'none' } } } })).toContain('An open change');
  });

  it('says when what git prints is cut off: a commit of 60,000 files shows no subject, and the older ones are there', async () => {
    const top = git('rev-parse', 'HEAD').trim();
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: dir, input: 'x', encoding: 'utf8', windowsHide: true }).trim();
    const names = Array.from({ length: 60_000 }, (_, i) => `100644 ${blob}\tbulk/${'a-long-folder-name-for-many-files/'.repeat(2)}file-${i}.txt`);
    execFileSync('git', ['update-index', '--index-info'], { cwd: dir, input: `${[...names, `100644 ${blob}\tprivate/z.md`].join('\n')}\n`, windowsHide: true });
    git('commit', '-q', '-m', 'Sixty thousand and a secret plan');
    try {
      expect((await new NodeRepoHost(() => Promise.resolve('git')).git(dir, ['log', '-n1', '--name-only'])).cut).toBe(true);
      const gated: RepoRef = { ...repos()[0]!, access: { source: 'game', pia: { default: 'open', folders: { 'game/private': 'none' } } } };
      const out = await tools.run('git_log', '{}', [gated]);
      expect(out).not.toContain('Sixty thousand');
      expect(out).toContain('An open change');
      expect(await call('repo_list', {})).toMatch(/cut/);
    } finally {
      git('reset', '-q', top);
    }
  });

  it('leaves the repository as it was: no file and no index change', async () => {
    const index = path.join(dir, '.git', 'index');
    // `git status` itself refreshes the index — read it before the index's time is taken.
    const status = git('status', '--porcelain');
    const before = fs.statSync(index).mtimeMs;
    await call('repo_list', {});
    await call('repo_grep', { query: 'nut' });
    await call('git_log', {});
    expect(fs.statSync(index).mtimeMs).toBe(before);
    expect(git('status', '--porcelain')).toBe(status);
  });
});
