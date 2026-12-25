import { execFile } from 'node:child_process';
import { gitEnv } from '../../../shared/node/git-env';

/** The names of all files of a large project take some megabytes. */
const MOST_ANSWER = 64 * 1024 * 1024;
/** `core.fsmonitor` of a repository names a program, and none is to be started from here. */
const SAFE = ['-c', 'core.quotepath=false', '-c', 'core.fsmonitor=false'];

/** One question to git that changes nothing; null when git has no answer. */
export function askGit(folder: string, ...args: readonly string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('git', [...SAFE, '-C', folder, ...args], { env: gitEnv({ GIT_OPTIONAL_LOCKS: '0' }), windowsHide: true, timeout: 30_000, maxBuffer: MOST_ANSWER }, (error, stdout) => resolve(error === null ? stdout.trim() : null));
  });
}
