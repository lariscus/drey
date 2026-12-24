import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { mergeSourceFromMessage, type GitOperation } from '../shared/status';

const exists = (path: string): Promise<boolean> => access(path).then(() => true, () => false);

/** The rebase under way, with the branch it moves. `git am` shares `rebase-apply` and is none. */
async function readRebase(gitDir: string): Promise<GitOperation | null> {
  for (const folder of ['rebase-merge', 'rebase-apply']) {
    const dir = join(gitDir, folder);
    if ((await exists(dir)) && !(await exists(join(dir, 'applying')))) {
      const head = (await readFile(join(dir, 'head-name'), 'utf8').catch(() => '')).trim();
      return { kind: 'rebase', source: head.startsWith('refs/heads/') ? head.slice('refs/heads/'.length) : null };
    }
  }
  return null;
}

/**
 * The merge or rebase git is in the middle of. A rebase is asked first: one that replays merges holds a `MERGE_HEAD`
 * of its own for a while.
 */
export async function readOperation(gitDir: string): Promise<GitOperation | null> {
  const rebase = await readRebase(gitDir);
  if (rebase !== null) {
    return rebase;
  }
  if (!(await exists(join(gitDir, 'MERGE_HEAD')))) {
    return null;
  }
  const message = await readFile(join(gitDir, 'MERGE_MSG'), 'utf8').catch(() => '');
  return { kind: 'merge', source: mergeSourceFromMessage(message) };
}

/** Goes on with a rebase without an editor: every commit keeps its message. */
export const REBASE_CONTINUE = ['-c', 'core.editor=true', 'rebase', '--continue'] as const;
