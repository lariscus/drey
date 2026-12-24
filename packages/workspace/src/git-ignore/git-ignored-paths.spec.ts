import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readdir } from 'node:fs/promises';
import { GitIgnoredPaths } from './git-ignored-paths';

let tmp = '';

function put(rel: string, content = ''): void {
  const file = path.join(tmp, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/** The files below `root` a walk keeps. */
async function kept(root: string): Promise<{ files: string[]; paths: GitIgnoredPaths }> {
  const paths = await GitIgnoredPaths.of(path.join(tmp, root));
  const files: string[] = [];
  const walk = async (folder: string): Promise<void> => {
    const entries = await readdir(path.join(tmp, root, folder), { withFileTypes: true });
    await paths.enter(folder, entries.map(({ name }) => name));
    for (const entry of entries.filter(({ name }) => !name.startsWith('.'))) {
      const rel = folder === '' ? entry.name : `${folder}/${entry.name}`;
      if (paths.ignores(rel, entry.isDirectory())) {
        continue;
      }
      await (entry.isDirectory() ? walk(rel) : files.push(rel));
    }
  };
  await walk('');
  return { files: files.sort(), paths };
}

beforeEach(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), 'drey-git-ignored-'));
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe('GitIgnoredPaths', () => {
  it('ignores nothing where there is no repository, whatever a .gitignore says', async () => {
    put('v/.gitignore', '*.md');
    put('v/a.md');
    expect((await kept('v')).files).toEqual(['a.md']);
  });

  it('follows the .gitignore files on the way, the nearer one first', async () => {
    put('v/.git/HEAD');
    put('v/.gitignore', 'node_modules/\n*.log.md\n');
    put('v/docs/.gitignore', '!keep.log.md\n/draft.md\n');
    for (const file of ['a.md', 'x.log.md', 'node_modules/p/readme.md', 'docs/keep.log.md', 'docs/draft.md', 'docs/sub/draft.md']) {
      put(`v/${file}`);
    }
    const { files, paths } = await kept('v');
    expect(files).toEqual(['a.md', 'docs/keep.log.md', 'docs/sub/draft.md']);
    expect(paths.isIgnored('node_modules/new/one.md')).toBe(true);
    expect(paths.isIgnored('docs/draft.md')).toBe(true);
    expect(paths.isIgnored('docs/new.md')).toBe(false);
  });

  it('reads the exclude file, also of a worktree', async () => {
    put('main/.git/info/exclude', 'secret.md\n');
    put('main/.git/worktrees/w/commondir', '../..\n');
    put('w/.git', `gitdir: ${path.join(tmp, 'main/.git/worktrees/w')}\n`);
    for (const root of ['main', 'w']) {
      put(`${root}/secret.md`);
      put(`${root}/a.md`);
      expect((await kept(root)).files).toEqual(['a.md']);
    }
  });

  it('lets a repository inside another follow its own rules', async () => {
    put('v/.git/HEAD');
    put('v/.gitignore', 'a.md\n');
    put('v/inner/.git/HEAD');
    put('v/inner/a.md');
    put('v/a.md');
    expect((await kept('v')).files).toEqual(['inner/a.md']);
  });

  it('takes the rules of the repository a vault lies in, unless that ignores the vault itself', async () => {
    put('r/.git/HEAD');
    put('r/.gitignore', '/docs/out/\nnotes/\n');
    put('r/docs/out/a.md');
    put('r/docs/b.md');
    put('r/notes/c.md');
    expect((await kept('r/docs')).files).toEqual(['b.md']);
    expect((await kept('r/notes')).files).toEqual(['c.md']);
  });

  it.each([
    ['everything in it', 'notes/*\n!notes/.gitkeep\n', ''],
    ['everything below it', 'notes/**\n', ''],
    ['all but one note', 'notes/*\n!notes/a.md\n', ''],
    ['every note anywhere', '*.md\n', ''],
    ['everything, in its own file', '', '*\n!.gitignore\n'],
  ])('leaves nothing out of a vault whose outer repository ignores %s', async (_case, outer, own) => {
    put('r/.git/HEAD');
    put('r/.gitignore', outer);
    put('r/notes/.gitignore', own);
    put('r/notes/a.md');
    put('r/notes/b.md');
    put('r/notes/sub/c.md');
    expect((await kept('r/notes')).files).toEqual(['a.md', 'b.md', 'sub/c.md']);
  });

  it('keeps the outer rules that mean single files or folders of the vault', async () => {
    put('r/.git/HEAD');
    put('r/.gitignore', '/*\n!/notes/\nnode_modules/\nnotes/draft*.md\n');
    put('r/notes/a.md');
    put('r/notes/draft1.md');
    put('r/notes/node_modules/p.md');
    expect((await kept('r/notes')).files).toEqual(['a.md']);
  });

  it('ignores a repository inside an ignored folder with it', async () => {
    put('r/.git/HEAD');
    put('r/.gitignore', 'repos/\n');
    put('r/repos/x/.git/HEAD');
    put('r/repos/x/n.md');
    put('r/a.md');
    expect((await kept('r')).files).toEqual(['a.md']);
  });
});
