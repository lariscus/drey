import { execFile } from 'node:child_process';
import { gitEnv } from '../../shared/node/git-env';

/** git as the commits of the memory call it. */
export const memoryGit =
  (program: () => Promise<string>) =>
  async (cwd: string, args: readonly string[]): Promise<string> => {
    const git = await program();
    return new Promise((resolve, reject) => {
      execFile(git, [...args], { cwd, windowsHide: true, env: gitEnv(), encoding: 'utf8' }, (error, stdout) => (error === null ? resolve(stdout) : reject(error)));
    });
  };
