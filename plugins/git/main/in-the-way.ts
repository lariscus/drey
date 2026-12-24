import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import type { MainPluginContext } from '../../../shared/plugin-api';
import type { GitRunner } from './git-runner';
import { RefusedError } from './unsaved-tabs';

/**
 * Files on disk that git does not track and a command would replace. For a file it ignores git does so without a word:
 * `switch` has an option against it, a merge honours it only in a fast-forward, and `pull`, a rebase and `stash apply`
 * have none. So Drey looks itself, right before the command.
 */

export class InTheWayError extends RefusedError {}

/** What a command brings into the tree. */
export interface Incoming {
  readonly commit: string;
  /**
   * The commit `commit` is compared with: a file the current branch dropped and nobody changed since comes back with
   * neither a merge nor a stash. Null when every file of `commit` is written, as the first step of a rebase does.
   */
  readonly since: string | null;
}

/** Paths go to git as arguments, so not all at once. */
const AT_ONCE = 100;
const NAMES = 5;

const lines = (out: string): string[] => out.split('\0').filter((path) => path !== '');

/** The files of `incoming` that the current commit does not have and the command writes. */
async function arriving(read: (args: readonly string[]) => Promise<string>, incoming: Incoming): Promise<string[]> {
  const head = await read(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']).then((out) => out.trim(), () => '');
  if (head === '') {
    return lines(await read(['ls-tree', '-r', '-z', '--name-only', incoming.commit]));
  }
  const names = ['diff', '--name-only', '--no-renames', '--no-ext-diff', '-z'];
  const missing = lines(await read([...names, '--diff-filter=A', head, incoming.commit, '--']));
  if (incoming.since === null || missing.length === 0) {
    return missing;
  }
  const changed = new Set(lines(await read([...names, incoming.since, incoming.commit, '--'])));
  return missing.filter((path) => changed.has(path));
}

/** What stands on disk where the files go: the path itself, or a file in place of one of its folders. */
async function standing(root: string, paths: readonly string[]): Promise<string[]> {
  const known = new Map<string, Promise<'none' | 'folder' | 'other'>>();
  const at = (path: string): Promise<'none' | 'folder' | 'other'> => {
    const asked = known.get(path) ?? lstat(join(root, path)).then((stats) => (stats.isDirectory() ? 'folder' : 'other'), () => 'none');
    known.set(path, asked);
    return asked;
  };
  const found = new Set<string>();
  for (const path of paths) {
    const parts = path.split('/');
    for (let depth = 1; depth <= parts.length; depth++) {
      const part = parts.slice(0, depth).join('/');
      const kind = await at(part);
      if (kind === 'other' || (kind === 'folder' && depth === parts.length)) {
        found.add(part);
      }
      if (kind !== 'folder') {
        break;
      }
    }
  }
  return [...found];
}

/** Refuses with the names when `incoming` would replace files of `root` git does not track. Runs in the command's own turn. */
export async function refuseInTheWay(ctx: Pick<MainPluginContext, 'i18n'>, git: GitRunner, root: string, incoming: Incoming): Promise<void> {
  // A queue of its own: the command waiting for this answer holds the repository's.
  const read = (args: readonly string[]): Promise<string> => git.run(root, args, { readOnly: true }, `${root}\0in-the-way`);
  const places = await standing(root, await arriving(read, incoming));
  const files: string[] = [];
  for (let i = 0; i < places.length; i += AT_ONCE) {
    // Without an exclude option this lists ignored files too.
    files.push(...lines(await read(['ls-files', '--others', '-z', '--', ...places.slice(i, i + AT_ONCE)])));
  }
  if (files.length > 0) {
    const named = files.slice(0, NAMES).join(', ') + (files.length > NAMES ? ', …' : '');
    throw new InTheWayError(ctx.i18n.t('git.main.in_the_way', { count: files.length, files: named }));
  }
}

/** Whether `git pull` replays the own commits on the current branch (`branch.<name>.rebase`, else `pull.rebase`). */
export async function pullRebases(git: GitRunner, root: string): Promise<boolean> {
  const read = (...args: string[]): Promise<string> => git.run(root, args, { readOnly: true }).then((out) => out.trim(), () => '');
  const branch = await read('branch', '--show-current');
  const value = (await read('config', '--get', `branch.${branch}.rebase`)) || (await read('config', '--get', 'pull.rebase'));
  return !['', 'false', 'no', 'off', '0'].includes(value.toLowerCase());
}

/**
 * The arguments that pull `upstream`, which was fetched just now, from the repository itself: the remote is not asked a
 * second time, and what comes is what was looked at. A rebase onto an upstream that was rewritten leaves out the
 * commits it dropped only when git pulls from the remote's own name, so that one asks again.
 */
export async function pullArguments(git: GitRunner, root: string, upstream: string, rebases: boolean): Promise<string[]> {
  const read = (...args: string[]): Promise<string> => git.run(root, args, { readOnly: true }).then((out) => out.trim(), () => '');
  const ref = await read('rev-parse', '--symbolic-full-name', '@{upstream}');
  if (upstream === '' || !ref.startsWith('refs/')) {
    return ['pull'];
  }
  // Where git would cut the own commits off; it knows none while the branch only grew since they split.
  const fork = rebases ? await read('merge-base', '--fork-point', ref, 'HEAD') : '';
  return fork !== '' && fork !== (await read('merge-base', upstream, 'HEAD')) ? ['pull'] : ['pull', '.', ref];
}
