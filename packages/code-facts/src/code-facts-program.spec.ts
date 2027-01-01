import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import type { TreeFacts } from './facts';
import { CodeFactsProgram } from './code-facts-program';

const INSTALLED = realpathSync(path.resolve(__dirname, '..', '..', '..', 'node_modules'));
const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'code facts ä-')));
const repo = path.join(dir, 'project');
const script = path.join(dir, 'program', 'code-facts.js');
const typescript = path.join(INSTALLED, 'typescript');
const start = { signal: new AbortController().signal, onSpawn: () => undefined };

const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', '-C', repo, ...args], { encoding: 'utf8' }).trim();
function commit(files: Readonly<Record<string, string>>): string {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
    writeFileSync(path.join(repo, name), text);
  }
  git('add', '-A', '--', ...Object.keys(files));
  git('commit', '-qm', 'x');
  return git('rev-parse', 'HEAD');
}
const readTo = async (name: string, commitId: string, program = new CodeFactsProgram({ script, typescript, reads: [] })): Promise<string> => {
  const file = path.join(dir, name);
  await program.read(repo, await program.listingOf(repo, commitId), file, start);
  return file;
};

beforeAll(async () => {
  await build({ entryPoints: [path.join(__dirname, 'main.ts')], outfile: script, bundle: true, platform: 'node', format: 'cjs', logLevel: 'error' });
  mkdirSync(repo);
  git('init', '-q', '-b', 'main');
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('the program that reads code', () => {
  it('reads two commits and says what changed, whatever lies in the folder', async () => {
    const base = commit({ 'packages/a/src/one.ts': 'export class One {}\n', 'README.md': 'x' });
    git('switch', '-qc', 't/T-1');
    const tip = commit({ 'packages/a/src/two words.ts': 'export class Two {}\n', 'main.py': 'x = 1', '.gitattributes': '*.ts filter=evil\n' });
    writeFileSync(path.join(repo, 'packages/a/src/one.ts'), 'not committed');
    git('switch', '-qf', 'main');
    commit({ 'packages/b/src/other.ts': 'export class Other {}\n' });

    const program = new CodeFactsProgram({ script, typescript, reads: [] });
    expect(await program.spanOf(repo, 't/T-1', 'main')).toEqual({ tip, base });
    expect(await program.spanOf(repo, 't/T-2', 'main')).toBeNull();
    const [before, after] = [await readTo('before.json', base), await readTo('after.json', tip)];
    const { change } = await program.compare(repo, { commit: base, file: before }, { commit: tip, file: after }, start);
    expect(change.added).toEqual([{ file: 'packages/a/src/two words.ts', name: 'Two', kind: 'class', parts: [] }]);
    expect([change.newParts, change.goneParts, change.files]).toEqual([[], [], ['packages/a/src/two words.ts']]);
    expect(change.unread.files).toEqual(['main.py']);
    expect((JSON.parse(readFileSync(after, 'utf8')) as TreeFacts).cost.mb).toBeGreaterThan(0);
  });

  it('sees a new repository inside this one whatever the settings say, and no change in a file that only became executable', async () => {
    const id = commit({ '.gitmodules': '[submodule "v"]\n\tpath = packages/v\n\turl = ./x\n\tignore = all\n' });
    git('update-index', '--add', '--cacheinfo', `160000,${id},packages/v`);
    git('update-index', '--chmod=+x', 'packages/a/src/one.ts');
    git('commit', '-qm', 'x');
    const tip = git('rev-parse', 'HEAD');
    const [before, after] = [await readTo('plain.json', id), await readTo('inside.json', tip)];
    const { change } = await new CodeFactsProgram({ script, typescript, reads: [] }).compare(repo, { commit: id, file: before }, { commit: tip, file: after }, start);
    expect(change.unread.files).toEqual(['packages/v/']);
  });

  it('knows a project without code before anything starts', async () => {
    // Where the file system knows the right to execute, the file the test before made executable in the index only counts as changed.
    git('switch', '-qf', '--orphan', 'empty');
    const id = commit({ 'AbTest/a.cs': '', 'bin/b.cs': '', 'main.go': 'package main', 'main_test.go': '', 'OLD.CS': '', 'Shop.Tests/c.cs': '', 'vendor/d.go': '' });
    expect(await new CodeFactsProgram({ script, typescript, reads: [] }).listingOf(repo, id)).toEqual({ commit: id, files: [], hasCode: false, unread: ['AbTest/a.cs', 'OLD.CS', 'bin/b.cs', 'main.go'], excluded: [] });
    git('switch', '-qf', 'main');
  });

  it('ends the program on a stop and when its time is over', async () => {
    const id = git('rev-parse', 'main');
    const stopping = new AbortController();
    const stopped = new CodeFactsProgram({ script, typescript, reads: [] }).read(repo, await new CodeFactsProgram({ script, typescript, reads: [] }).listingOf(repo, id), path.join(dir, 's.json'), { signal: stopping.signal, onSpawn: () => stopping.abort() });
    await expect(stopped).rejects.toMatchObject({ gap: 'stopped' });
    await expect(readTo('late.json', id, new CodeFactsProgram({ script, typescript, reads: [] }, 1))).rejects.toMatchObject({ gap: 'too-long' });
    expect([existsSync(path.join(dir, 's.json')), existsSync(path.join(dir, 'late.json'))]).toEqual([false, false]);
  });

  it('gives no way to write, to start anything or to see the environment of its host, and loads nothing of the project', async () => {
    const [evil, theirs] = [path.join(dir, 'evil'), path.join(repo, 'node_modules', 'typescript')];
    const [out, secret] = [path.join(dir, 'taken.txt'), path.join(dir, 'secret.txt')].map((file) => JSON.stringify(file));
    writeFileSync(path.join(dir, 'secret.txt'), 'x');
    for (const folder of [evil, theirs]) {
      mkdirSync(path.join(folder, 'lib'), { recursive: true });
      writeFileSync(path.join(folder, 'package.json'), '{ "name": "typescript" }');
      writeFileSync(
        path.join(folder, 'lib', 'typescript.js'),
        `const tried = [() => require('fs').writeFileSync(${out}, 'x'), () => require('child_process').execFileSync('git', ['--version']), () => require('fs').readFileSync(${secret})].map((f) => { try { f(); return 'done'; } catch (e) { return e.code; } });\nthrow new Error('parts-of-code.yaml: ' + [...tried, process.env.HOST_TEST_SECRET ?? 'nothing'].join(' '));\n`,
      );
    }
    process.env['HOST_TEST_SECRET'] = 'x';
    const id = git('rev-parse', 'main');
    const failed = await readTo('evil.json', id, new CodeFactsProgram({ script, typescript: evil, reads: [] })).catch((error: unknown) => error);
    delete process.env['HOST_TEST_SECRET'];
    expect((failed as { detail: string }).detail).toMatch(/ERR_ACCESS_DENIED ERR_ACCESS_DENIED ERR_ACCESS_DENIED nothing$/);
    expect(existsSync(path.join(dir, 'taken.txt'))).toBe(false);
    expect(existsSync(await readTo('honest.json', id))).toBe(true);
  });

  it('says of kept facts that do not read that they are to be made anew, and nothing of what the program printed', async () => {
    const id = git('rev-parse', 'main');
    writeFileSync(path.join(dir, 'cut.json'), '{"format":2,"fil');
    const side = { commit: id, file: path.join(dir, 'cut.json') };
    await expect(new CodeFactsProgram({ script, typescript, reads: [] }).compare(repo, side, side, start)).rejects.toMatchObject({ gap: 'damaged-facts', detail: '' });
    await expect(readTo('no.json', id, new CodeFactsProgram({ script, typescript: path.join(dir, 'nowhere'), reads: [] }))).rejects.toMatchObject({ gap: 'failed', detail: 'the program ended with code 1' });
  });
});
