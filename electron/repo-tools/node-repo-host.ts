/**
 * The repository tools' host on this machine (req-611): the installed git (ADR-0065) and the file
 * system, read-only. Git runs without a shell, with no terminal prompt and no optional locks (a read
 * never refreshes the index), its output capped; a file is read only up to the bytes asked for.
 */
import { execFile } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { readSingleLinkHead } from '../../packages/workspace/src/deny/single-link-read';
import { gitEnv } from '../../shared/node/git-env';
import type { GitResult, RepoHost } from '../../shared/repo-tools';

/** What one git run may print before it is cut off. */
const MAX_GIT_OUTPUT = 4 * 1024 * 1024;

/** A read-only git command that has not answered in this long is stopped (a hung credential helper). */
const GIT_TIMEOUT_MS = 30_000;

const slashes = (path: string): string => path.replace(/\\/g, '/');

export class NodeRepoHost implements RepoHost {
  constructor(private readonly program: () => Promise<string>) {}

  async git(root: string, args: readonly string[], signal?: AbortSignal): Promise<GitResult> {
    const program = await this.program();
    return new Promise((resolve, reject) => {
      execFile(
        program,
        [...args],
        {
          cwd: root,
          windowsHide: true,
          maxBuffer: MAX_GIT_OUTPUT,
          timeout: GIT_TIMEOUT_MS,
          encoding: 'utf8',
          ...(signal !== undefined ? { signal } : {}),
          env: gitEnv({ GIT_OPTIONAL_LOCKS: '0', GIT_PAGER: 'cat' }),
        },
        (error, stdout, stderr) => {
          if (error !== null && (error as { code?: unknown }).code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
            resolve({ code: 0, stdout, stderr, cut: true });
            return;
          }
          if (error !== null && typeof (error as { code?: unknown }).code !== 'number') {
            // Not started, timed out, cut off at the output cap, or cancelled.
            reject(error);
            return;
          }
          resolve({ code: error === null ? 0 : ((error as { code: number }).code), stdout, stderr });
        },
      );
    });
  }

  async stat(absPath: string): Promise<{ size: number; file: boolean; links: number } | null> {
    try {
      const info = await stat(absPath);
      return { size: info.size, file: info.isFile(), links: info.nlink };
    } catch {
      return null;
    }
  }

  async realpath(absPath: string): Promise<string> {
    return slashes(await realpath(absPath));
  }

  /** D-337: rejects with a `LinkedFileRefusal` for a file with a second name on disk (a hard link). */
  readHead(absPath: string, maxBytes: number): Promise<Uint8Array> {
    return readSingleLinkHead(absPath, maxBytes);
  }
}
