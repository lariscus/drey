import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(__dirname, '..', '..', '..');
const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'architecture check ä-')));
const repo = path.join(dir, 'project');
const program = path.join(dir, 'program');
const RULES = 'docs/architecture/change-rules.yaml';

const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', '-C', repo, ...args], { encoding: 'utf8' }).trim();
function commit(files: Readonly<Record<string, string>>): void {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
    writeFileSync(path.join(repo, name), text);
  }
  git('add', '-A');
  git('commit', '-qm', 'x');
}
/** A branch off another one with these files. */
function branch(name: string, files: Readonly<Record<string, string>>, from = 'main'): string {
  git('switch', '-qc', name, from);
  commit(files);
  git('switch', '-q', 'main');
  return name;
}
/** The command as a build server starts it: its exit code and what it wrote. */
function check(...args: string[]): { readonly code: number | null; readonly text: string } {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^NoDefaultCurrentDirectoryInExePath$/i.test(name)));
  const { status, stdout } = spawnSync(process.execPath, [path.join(program, 'architecture-check.js'), ...args], { cwd: repo, encoding: 'utf8', env });
  return { code: status, text: stdout };
}
const against = (head: string, ...more: string[]): ReturnType<typeof check> => check('--base', 'main', '--head', head, ...more);

function planned(...lines: string[]): string {
  const file = path.join(dir, 'planned.change.md');
  writeFileSync(file, ['### Architecture change', '- verdict: changes', '- why: x', '- asks: component; missing: "A loader gets the notes from a server."', ...lines, '<!-- end of pages -->'].join('\n'));
  return file;
}
const LOADER = 'export class Loader { load(): Promise<unknown> { return fetch("x"); } }\n';
const rule = (fact: string): string => `rules:\n  - fact: ${fact}\n    where: "**"\n    level: silent\n    since: 2026-12-25\n    because: x\n`;

beforeAll(() => {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'bundle-architecture-check.mjs'), program]);
  mkdirSync(repo);
  git('init', '-q', '-b', 'main');
  commit({
    'src/save/saver.ts': 'export class Saver { save(): void {} }\n',
    'docs/architecture/README.md': '# Building block view\n\n`Saver` writes, `Loader` reads.\n',
    'scripts/build.mjs': 'export const a = 1;\n',
    'tools/words.mjs': 'export const words = 1;\n',
    'src/text/text.ts': "import { words } from '../../tools/words.mjs';\nexport const text = words;\n",
  });
  branch('loader', { 'src/load/loader.ts': LOADER });
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('architecture-check', () => {
  it('ends with 0 when nothing asks or all of it was confirmed, with 1 when it differs', () => {
    const quiet = against(branch('quiet', { 'src/save/saver.ts': 'export class Saver { save(): void { /* waits */ } }\n' }));
    expect(quiet).toMatchObject({ code: 0, text: expect.stringMatching(/^Nothing to confirm: /) as string });

    writeFileSync(path.join(repo, 'src/save/saver.ts'), 'not committed');
    const refused = against('loader');
    expect(refused).toMatchObject({ code: 1, text: expect.stringMatching(/^Differs: 2 changes need a confirmation\.\n/) as string });
    expect(refused.text).toContain('  - named component Loader in src/load/loader.ts:1\n');
    expect(git('status', '--porcelain')).toBe('M src/save/saver.ts');
    git('restore', '.');

    const loader = '- new: Loader in src/load; decides: when a note is read';
    expect(against('loader', '--plan', planned(loader))).toMatchObject({ code: 0, text: expect.stringMatching(/^As confirmed: /) as string });
    const { code, text } = against('loader', '--json', '--plan', planned(loader, '- new: Cache in src/load; decides: what is kept'));
    expect(code).toBe(1);
    expect(JSON.parse(text)).toMatchObject({ format: 1, verdict: 'differs', planned: 'changes', items: [{ name: 'Loader', standing: 'as_confirmed' }, { name: 'Cache', standing: 'missing', planLine: 6 }] });
  });

  it('ends with 2 when nobody can tell, with 3 when the call is wrong', () => {
    commit({ 'src/save/later.ts': 'export class Later {}\n' });
    expect(against('loader').text).not.toContain('Later'); // the base went on, and the branch took nothing away
    const cut = path.join(dir, 'cut');
    execFileSync('git', ['clone', '-q', '--depth', '1', '--no-single-branch', pathToFileURL(repo).href, cut], { stdio: 'ignore' });
    expect(against('origin/loader', '--repo', cut)).toMatchObject({ code: 2, text: expect.stringContaining('git fetch --unshallow') as string });
    expect(check('--base', 'nowhere')).toMatchObject({ code: 2, text: expect.stringMatching(/^Not proven: This clone has no commit nowhere\./) as string });
    git('switch', '-q', '--orphan', 'go');
    commit({ 'main.go': 'package main' });
    commit({ 'more.go': 'package main' });
    git('switch', '-q', 'main');
    expect(check('--base', 'go~1', '--head', 'go')).toMatchObject({ code: 2, text: 'Not proven: There is no TypeScript and no JavaScript.\n' });

    expect(check('--base', 'loader', '--head', 'loader~1')).toMatchObject({ code: 2, text: expect.stringContaining('the right way round') as string });
    git('tag', 'python', 'main');
    git('branch', 'python', 'loader');
    expect(against('python')).toMatchObject({ code: 2, text: expect.stringContaining('python means several things') as string });
    git('tag', '-d', 'python');
    git('branch', '-qD', 'python');

    const wrong = path.join(dir, 'wrong.change.md');
    writeFileSync(wrong, '# Nothing here\n');
    for (const args of [[], ['--base', 'main', '--loud'], ['--base', 'main', '--plan', ''], ['--base', 'main', '--plan', wrong], ['--base', 'main', '--repo', dir], ['--base', 'main', '--head', 'loader', '--rules', 'no.yaml']]) {
      const { code, text } = check(...args, '--json');
      expect([args, code, (JSON.parse(text) as { verdict: string }).verdict]).toEqual([args, 3, 'could_not_run']);
    }
  });

  it('knows a component by the pages of today, also in a branch that is older than they are', () => {
    commit({ 'docs/architecture/late.md': '# Building block view\n\n`Late` waits.\n' });
    expect(against(branch('old', { 'src/late/late.ts': 'export class Late {}\n' }, 'main~1'))).toMatchObject({ code: 1, text: expect.stringContaining('named component Late') as string });
  });

  it('runs no git that lies in the repository', () => {
    copyFileSync(process.execPath, path.join(repo, 'git.exe')); // any program that is not git
    expect(against('old').code).toBe(1);
    rmSync(path.join(repo, 'git.exe'));
  });

  it('weighs a branch by the rules of its base, whatever the branch makes of them', () => {
    const own = against(branch('loose', { 'src/part/one.ts': LOADER, [RULES]: rule('named-component') }));
    expect(own).toMatchObject({ code: 1, text: expect.stringContaining(`The branch changes ${RULES}.`) as string });
    expect(own.text).toContain('named component Loader');
    expect(own.text).toContain(`fixed rule change-rules.yaml in ${RULES}`);
    const confirmed = planned('- new: Loader in src/part; decides: when a note is read', '- decision: new: `change-rules.yaml` says what is asked');
    expect(against('loose', '--plan', confirmed).text).not.toContain('fixed rule');
    expect(against(branch('broken', { [RULES]: rule('new-moon') }))).toMatchObject({ code: 1, text: expect.stringContaining('unknown fact new-moon') as string });
    commit({ [RULES]: rule('named-component') });
    expect(against('loose').text).not.toContain('named component Loader');
    git('switch', '-qc', 'without', 'main');
    git('rm', '-q', RULES);
    git('commit', '-qm', 'x');
    git('switch', '-q', 'main');
    expect(against('without')).toMatchObject({ code: 1, text: expect.stringContaining(`fixed rule change-rules.yaml in ${RULES}`) as string });
  });

  it('gives no 0 for a product file nobody read, and names a build script that decides nothing', () => {
    const script = against(branch('script', { 'scripts/##vso[task.complete].mjs': '1;\n' }));
    expect(script).toMatchObject({ code: 0, text: expect.stringContaining('scripts/# #vso[task.complete].mjs') as string });
    expect(script.text).not.toContain('##');
    expect(against(branch('python', { 'src/save/fast.py': 'x = 1' }))).toMatchObject({ code: 2, text: expect.stringContaining('src/save/fast.py') as string });
    expect(against(branch('taken', { 'tools/words.mjs': 'export const words = 2;\n' }))).toMatchObject({ code: 2, text: expect.stringContaining('tools/words.mjs') as string });
  });
});
