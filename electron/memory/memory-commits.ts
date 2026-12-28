import { execFile } from 'node:child_process';
import { MEMORY_DIR } from '../../packages/workspace/src/memory/memory-entry';
import { gitEnv } from '../../shared/node/git-env';

/**
 * Where a project's main folder is a git working tree, each change of its memory is one commit of the memory folder
 * alone (ADR-0127): agents work in other checkouts of it and find only what is committed. What the owner staged stays
 * staged. A commit git refuses leaves the files as they are written, for the next one to take along.
 */
export class MemoryCommits {
  constructor(
    private readonly program: () => Promise<string>,
    private readonly log: (message: string) => void,
  ) {}

  async commit(main: string, what: string): Promise<void> {
    const inside = await this.git(main, ['rev-parse', '--is-inside-work-tree']).catch(() => '');
    if (inside.trim() !== 'true') {
      return;
    }
    try {
      await this.git(main, ['add', '-A', '--', MEMORY_DIR]);
      if ((await this.git(main, ['diff', '--cached', '--name-only', '--', MEMORY_DIR])).trim() !== '') {
        await this.git(main, ['commit', '-q', '-m', `Workspace memory: ${what}`, '--', MEMORY_DIR]);
      }
    } catch (error) {
      this.log(`the memory in ${main} is written, but not committed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async git(cwd: string, args: readonly string[]): Promise<string> {
    const program = await this.program();
    return new Promise((resolve, reject) => {
      execFile(program, [...args], { cwd, windowsHide: true, env: gitEnv(), encoding: 'utf8' }, (error, stdout) => (error === null ? resolve(stdout) : reject(error)));
    });
  }
}
