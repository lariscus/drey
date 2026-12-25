import { execFile } from 'node:child_process';
import { gitEnv } from '../../../shared/node/git-env';

/** One question to git that changes nothing; null when git has no answer. */
export function askGit(folder: string, ...args: readonly string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('git', ['-c', 'core.quotepath=false', '-C', folder, ...args], { env: gitEnv({ GIT_OPTIONAL_LOCKS: '0' }), windowsHide: true, timeout: 30_000 }, (error, stdout) => resolve(error === null ? stdout.trim() : null));
  });
}
