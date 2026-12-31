/**
 * Runs the installed `gh` with its own login. No shell, no question on a terminal, and no line of its output but the answer:
 * Drey asks it for no token and shows none. The calls themselves stand in `github-host.ts`.
 */
import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { PipelineError } from './pipeline-host';

/** A log is long; the 1 MB default would cut it. */
const MAX_BUFFER = 64 * 1024 * 1024;

const MISSING = 'The program `gh` was not found. Tell the user: install GitHub CLI from https://cli.github.com, sign in with `gh auth login` in a terminal, then start Drey again.';
const SIGNED_OUT = '`gh` is not signed in to GitHub. Tell the user to run `gh auth login` in a terminal.';
const NOT_ON_GITHUB = 'This repository has no remote on a GitHub that `gh` is signed in to. Tell the user; for a GitHub of a company he signs in with `gh auth login --hostname <its address>`.';

/** What of his environment would point gh at another repository, or print its traffic. */
const LEFT_OUT: ReadonlySet<string> = new Set(['GH_REPO', 'GH_DEBUG', 'DEBUG', 'GH_FORCE_TTY']);

/** Drey asks for runs and nothing else, so gh reports no use of itself and looks for no update of itself. */
export function ghEnv(from: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const kept = Object.entries(from).filter(([name]) => !LEFT_OUT.has(name.toUpperCase()));
  return { ...Object.fromEntries(kept), GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_TELEMETRY: 'false', NO_COLOR: '1' };
}

/** What went wrong, from how gh ended and what it said. */
export function ghFailure(code: unknown, stderr: string): PipelineError {
  if (code === 'ENOENT') {
    return new PipelineError('setup', MISSING);
  }
  if (/none of the git remotes|no git remotes found/i.test(stderr)) {
    return new PipelineError('setup', NOT_ON_GITHUB);
  }
  // gh ends with 4 where it has no login at all; a login that ran out is an ordinary failure with this answer.
  if (code === 4 || /HTTP 401|Bad credentials/i.test(stderr)) {
    return new PipelineError('setup', SIGNED_OUT);
  }
  if (/HTTP 404|HTTP 410|not found/i.test(stderr)) {
    return new PipelineError('gone', 'GitHub does not have this, or no longer.');
  }
  return new PipelineError('failed', stderr.trim() === '' ? '`gh` failed without a message.' : stderr.trim());
}

/** How gh is started; the specs put a stand-in here. */
export interface GhCommand {
  readonly file: string;
  readonly first?: readonly string[];
}

export class GhProgram {
  constructor(private readonly command: GhCommand = { file: 'gh' }) {}

  async run(folder: string, args: readonly string[], signal: AbortSignal): Promise<string> {
    // A folder that is gone looks to the system like a program that is not there.
    if (!(await stat(folder).then((at) => at.isDirectory(), () => false))) {
      throw new PipelineError('gone', 'The folder of the repository is gone.');
    }
    const { file, first = [] } = this.command;
    return new Promise((resolve, reject) => {
      execFile(file, [...first, ...args], { cwd: folder, windowsHide: true, maxBuffer: MAX_BUFFER, encoding: 'utf8', env: ghEnv(), signal }, (error, stdout, stderr) => {
        if (error === null) {
          resolve(stdout);
        } else {
          reject(signal.aborted ? error : ghFailure(error.code, stderr));
        }
      });
    });
  }
}
