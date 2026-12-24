/**
 * Which paths of a folder tree git ignores (ADR-0116), told from the `.gitignore` files on the way and the
 * repository's own `.git/info/exclude`, without asking git: it works where git is not installed and costs a tree that
 * is no repository only the look for a `.git` in the folders above it.
 *
 * Two things git knows and this does not: a file that is tracked although a line names it counts as ignored here, and
 * the ignore file a person sets for all his repositories (`core.excludesFile`) is not read.
 */
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { bytesOf, foldAscii, parseIgnoreFile, ruleMatches, type IgnoreRule } from './ignore-rules';

const FOLD_CASE = process.platform === 'win32' || process.platform === 'darwin';

/** One ignore file: its rules, and the folder they count from, relative to the repository. */
interface Layer {
  readonly base: string;
  readonly rules: readonly IgnoreRule[];
}

/** A repository as a folder of the tree sees it: where the folder lies in it, and the rules that hold there. */
interface Scope {
  /** The folder of the tree the repository starts at; null when it starts above the tree. */
  readonly start: string | null;
  /** The tree's own place in a repository that starts above it. */
  readonly offset: string;
  /** The later a layer, the more it counts. */
  readonly layers: readonly Layer[];
}

const joined = (folder: string, name: string): string => (folder === '' ? name : `${folder}/${name}`);
const parentOf = (rel: string): string => (rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '');
const textOf = (file: string): Promise<string> => fsp.readFile(file, 'utf8').catch(() => '');

async function layersOf(file: string, base: string): Promise<Layer[]> {
  const rules = parseIgnoreFile(await textOf(file), FOLD_CASE);
  return rules.length === 0 ? [] : [{ base, rules }];
}

/** The repository's `info/exclude`; a worktree and a submodule keep it where their `.git` file points. */
async function excludeOf(repository: string): Promise<Layer[]> {
  const dotGit = path.join(repository, '.git');
  const pointer = /^gitdir:\s*(.+?)\s*$/m.exec(await textOf(dotGit));
  const gitDir = pointer === null ? dotGit : path.resolve(repository, pointer[1]);
  const common = pointer === null ? '' : (await textOf(path.join(gitDir, 'commondir'))).trim();
  return layersOf(path.join(gitDir, common === '' ? '.' : common, 'info', 'exclude'), '');
}

const spelledForGit = (rel: string): string => (FOLD_CASE ? foldAscii(bytesOf(rel)) : bytesOf(rel));

/** Whether the layers ignore `rel` (relative to the repository), the folders above it being taken in. */
function ignoredBy(layers: readonly Layer[], rel: string, isFolder: boolean): boolean {
  const spelled = spelledForGit(rel);
  for (const { base, rules } of [...layers].reverse()) {
    const from = spelledForGit(base);
    if (from !== '' && !spelled.startsWith(`${from}/`)) {
      continue;
    }
    const inside = from === '' ? spelled : spelled.slice(from.length + 1);
    for (let at = rules.length - 1; at >= 0; at--) {
      if (ruleMatches(rules[at], inside, isFolder)) {
        return !rules[at].negated;
      }
    }
  }
  return false;
}

/** A name no pattern means: what ignores it ignores whatever lies there. */
const ANY = '\uE000\uE000';

/** Whether the layers ignore any note of `folder`, or any folder in it with its notes: they mean the folder, not some of its files. */
function ignoresAll(layers: readonly Layer[], folder: string): boolean {
  return ignoredBy(layers, `${folder}/${ANY}.md`, false) || ignoredBy(layers, `${folder}/${ANY}`, true) || ignoredBy(layers, `${folder}/${ANY}/${ANY}.md`, false);
}

/**
 * The repository `root` lies in, when it starts above it. None when it ignores `root` as a whole: the folder itself,
 * or whatever lies in it (`notes/*`, also with a single `!notes/keep.md`, also by a `*` in the folder's own
 * `.gitignore`). The owner opened the folder as a vault, so its notes have to be found, and that repository's rules say
 * nothing about which of them.
 */
async function outerScope(root: string): Promise<Scope | null> {
  let repository = path.resolve(root);
  for (let above = path.dirname(repository); ; above = path.dirname(above)) {
    if (await fsp.stat(path.join(above, '.git')).then(() => true, () => false)) {
      repository = above;
      break;
    }
    if (above === path.dirname(above)) {
      return null;
    }
  }
  const offset = path.relative(repository, path.resolve(root)).split(path.sep).join('/');
  const layers = [...(await excludeOf(repository)), ...(await layersOf(path.join(repository, '.gitignore'), ''))];
  const names = offset.split('/');
  for (let depth = 1; depth <= names.length; depth++) {
    const folder = names.slice(0, depth).join('/');
    if (ignoredBy(layers, folder, true)) {
      return null;
    }
    if (depth === names.length) {
      const own = await layersOf(path.join(repository, folder, '.gitignore'), folder);
      return ignoresAll([...layers, ...own], folder) ? null : { start: null, offset, layers };
    }
    layers.push(...(await layersOf(path.join(repository, folder, '.gitignore'), folder)));
  }
  return null;
}

/** A move that is not done yet, as absolute paths. `toRoot`: the vault it leads into. */
export interface PendingMove {
  readonly from: string;
  readonly toRoot: string;
  /** Its new place below `toRoot`. */
  readonly toRel: string;
}

export class GitIgnoredPaths {
  /** The scope from a folder on, for each folder of the tree where it changes. */
  private readonly scopes = new Map<string, Scope>();

  private constructor(
    private readonly root: string,
    private readonly diskPath: (folder: string) => string = (folder) => path.join(root, folder),
  ) {}

  /** For the files `move` brings into `folders`, before it is done: a folder that moves takes its own ignore files along. */
  static async afterMove(move: PendingMove, folders: readonly string[]): Promise<GitIgnoredPaths> {
    const { from, toRoot, toRel } = move;
    const isMoved = (folder: string): boolean => folder === toRel || folder.startsWith(`${toRel}/`);
    const diskPath = (folder: string): string => (isMoved(folder) ? path.join(from, folder.slice(toRel.length)) : path.join(toRoot, folder));
    const paths = new GitIgnoredPaths(toRoot, diskPath);
    await paths.start();
    const all = new Set(folders.flatMap((folder) => ['', ...folder.split('/').map((_, at, names) => names.slice(0, at + 1).join('/'))]));
    for (const folder of [...all].sort((a, b) => a.length - b.length)) {
      await paths.enter(folder, await fsp.readdir(diskPath(folder)).catch(() => []));
    }
    return paths;
  }

  /** For the tree below `root`, before it is walked. */
  static async of(root: string): Promise<GitIgnoredPaths> {
    const paths = new GitIgnoredPaths(root);
    await paths.start();
    return paths;
  }

  private async start(): Promise<void> {
    if (await fsp.stat(path.join(this.root, '.git')).then(() => true, () => false)) {
      return;
    }
    const outer = await outerScope(this.root);
    if (outer !== null) {
      this.scopes.set('', outer);
    }
  }

  /** The walk is in `folder` ('' = the root), which holds `names`; called for a folder before what it holds is judged. */
  async enter(folder: string, names: readonly string[]): Promise<void> {
    const at = this.diskPath(folder);
    let scope = this.scopeAt(folder);
    if (names.includes('.git')) {
      scope = { start: folder, offset: '', layers: await excludeOf(at) };
      this.scopes.set(folder, scope);
    }
    if (scope !== null && names.includes('.gitignore')) {
      const own = await layersOf(path.join(at, '.gitignore'), this.inRepository(scope, folder));
      this.scopes.set(folder, { ...scope, layers: [...scope.layers, ...own] });
    }
  }

  /** Whether git ignores `rel` by its own name; the folders above it are taken in, or the walk would not be here. */
  ignores(rel: string, isFolder: boolean): boolean {
    const scope = this.scopeAt(parentOf(rel));
    return scope !== null && ignoredBy(scope.layers, this.inRepository(scope, rel), isFolder);
  }

  /** Whether git ignores the file `rel`, by its own name or a folder above it. As the walk saw the ignore files. */
  isIgnored(rel: string): boolean {
    const names = rel.split('/');
    return names.some((_, at) => this.ignores(names.slice(0, at + 1).join('/'), at < names.length - 1));
  }

  private scopeAt(folder: string): Scope | null {
    for (let at = folder; ; at = parentOf(at)) {
      const scope = this.scopes.get(at);
      if (scope !== undefined || at === '') {
        return scope ?? null;
      }
    }
  }

  private inRepository(scope: Scope, rel: string): string {
    if (scope.start === null) {
      return rel === '' ? scope.offset : joined(scope.offset, rel);
    }
    return scope.start === '' ? rel : rel.slice(scope.start.length + 1);
  }
}
