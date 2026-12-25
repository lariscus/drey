import { execFile } from 'node:child_process';
import { gitEnv } from '../../../shared/node/git-env';

/** The names of all files of a large project take some megabytes. */
const MOST_ANSWER = 64 * 1024 * 1024;
/** `core.fsmonitor` of a repository names a program, and none is to be started from here. */
const SAFE = ['-c', 'core.quotepath=false', '-c', 'core.fsmonitor=false'];

/** One question to git that changes nothing; null when git says no. It fails when git gave no answer at all: then nothing is known. */
export function askGit(folder: string, ...args: readonly string[]): Promise<string | null> {
  return new Promise((resolve, reject) => {
    execFile('git', [...SAFE, '-C', folder, ...args], { env: gitEnv({ GIT_OPTIONAL_LOCKS: '0' }), windowsHide: true, timeout: 30_000, maxBuffer: MOST_ANSWER }, (error, stdout) => {
      if (error !== null && typeof error.code !== 'number') {
        reject(new Error('Git gave no answer.')); // it was not found, took too long or said too much
      } else {
        resolve(error === null ? stdout.trim() : null);
      }
    });
  });
}
