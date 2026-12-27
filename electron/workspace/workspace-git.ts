import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { gitEnv } from '../../shared/node/git-env';
import { killTree } from '../../shared/node/process-tree';

/** What a git call ended with: ok, or git's own last line (the cause, not a guess). */
export type GitOutcome = { readonly ok: true } | { readonly ok: false; readonly detail: string };

/** The message of a new repository's first commit (as the tickets plugin's `RepoInitializer`). */
export const FIRST_COMMIT_MESSAGE = 'Initial commit';

/** Git's refusal to commit without a name and an email. */
const NO_IDENTITY = /tell me who you are|unable to auto-detect|empty ident|user\.(name|email)/i;

/** A running git call: its end, and a way to stop it. */
export interface GitRun {
  readonly done: Promise<GitOutcome>;
  cancel(): void;
}

/**
 * The installed git for the workspace's repositories (ADR-0065: Drey runs git, never a
 * reimplementation; req-508b). `checkRemote` is `git ls-remote` — seconds, it catches a typo,
 * a missing repository and missing rights before anything is made; `clone` is
 * `git clone --progress`, its percentage read from git's own progress lines. No timeout
 * (a credential manager may ask the user to sign in); the caller cancels.
 */
export class WorkspaceGit {
  constructor(private readonly program: () => Promise<string>) {}

  async checkRemote(url: string): Promise<GitRun> {
    return this.run(['ls-remote', '--heads', '--', url], () => undefined);
  }

  async clone(url: string, destination: string, onPercent: (percent: number) => void, branch?: string): Promise<GitRun> {
    const pick = branch === undefined || branch.trim() === '' ? [] : ['--branch', branch.trim()];
    return this.run(['clone', '--progress', ...pick, '--', url, destination], (line) => {
      const percent = clonePercent(line);
      if (percent !== null) {
        onPercent(percent);
      }
    });
  }

  /**
   * A new empty repository (req-644b): `git init -b main` in `folder`, then an empty first
   * commit, so a run can cut a worktree from it at once. `main` is set explicitly for the
   * repositories Drey makes, not the user's `init.defaultBranch` (platform note on the board).
   * The same steps as the tickets plugin's `RepoInitializer`; when git has no identity to commit
   * with, the commit is made as `Drey`.
   */
  async initRepository(folder: string): Promise<GitOutcome> {
    const init = await this.init(folder);
    if (!init.ok) {
      return init;
    }
    const commit = ['commit', '--allow-empty', '-m', FIRST_COMMIT_MESSAGE];
    const first = await (await this.run(commit, () => undefined, folder)).done;
    if (first.ok || !NO_IDENTITY.test(first.detail)) {
      return first;
    }
    return (await this.run(['-c', 'user.name=Drey', '-c', 'user.email=drey@localhost', ...commit], () => undefined, folder)).done;
  }

  private async init(folder: string): Promise<GitOutcome> {
    return (await this.run(['init', '-b', 'main'], () => undefined, folder)).done;
  }

  /** A new repository of a folder that holds files: they are its first commit. */
  async startRepository(folder: string): Promise<GitOutcome> {
    const init = await this.init(folder);
    return init.ok ? this.firstCommit(folder) : init;
  }

  /** *Add remote…* (req-644b): `git remote add origin <url>` in a repository that has none. */
  async addRemote(folder: string, url: string): Promise<GitOutcome> {
    return (await this.run(['remote', 'add', 'origin', url], () => undefined, folder)).done;
  }

  /**
   * *Make first commit* (req-645) on a repository with no commit: `git add -A`, then a commit of what
   * is there — an empty one when nothing is (board open point 4: no file is invented). As `Drey` when
   * git has no identity. Nothing is pushed (ADR-0065).
   */
  async firstCommit(folder: string): Promise<GitOutcome> {
    const added = await (await this.run(['add', '-A'], () => undefined, folder)).done;
    if (!added.ok) {
      return added;
    }
    const commit = ['commit', '--allow-empty', '-m', FIRST_COMMIT_MESSAGE];
    const first = await (await this.run(commit, () => undefined, folder)).done;
    if (first.ok || !NO_IDENTITY.test(first.detail)) {
      return first;
    }
    return (await this.run(['-c', 'user.name=Drey', '-c', 'user.email=drey@localhost', ...commit], () => undefined, folder)).done;
  }

  /** The Branch field's choices (req-645): local branches, then remote ones without their remote, each once. */
  async branches(folder: string): Promise<readonly string[]> {
    const out = await this.output(['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes'], folder);
    const names = (out ?? '')
      .split(/\r?\n/)
      .map((ref) => ref.trim())
      .filter((ref) => ref !== '' && !ref.endsWith('/HEAD'))
      .map((ref) => (ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref.replace(/^refs\/remotes\/[^/]+\//, '')));
    return [...new Set(names)];
  }

  /** A URL's branches (`git ls-remote --heads`), for a clone row's Branch field; empty for an empty remote. */
  async remoteBranches(url: string): Promise<readonly string[]> {
    const out = await this.output(['ls-remote', '--heads', '--', url]);
    return (out ?? '')
      .split(/\r?\n/)
      .map((line) => /\trefs\/heads\/(.+)$/.exec(line.trim())?.[1] ?? '')
      .filter((name) => name !== '');
  }

  /** Whether `refs/heads/<branch>` exists. */
  async hasLocalBranch(folder: string, branch: string): Promise<boolean> {
    return (await this.output(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], folder)) !== null;
  }

  /** The local branch of a remote-only one (`git branch --track <b> origin/<b>`): the crew needs a local integration branch. */
  async trackBranch(folder: string, branch: string): Promise<GitOutcome> {
    return (await this.run(['branch', '--track', branch, `origin/${branch}`], () => undefined, folder)).done;
  }

  /** stdout of a short git call; null when it fails. */
  private async output(args: readonly string[], cwd?: string): Promise<string | null> {
    const program = (await this.program()).trim() || 'git';
    return new Promise((resolve) => {
      execFile(program, [...args], { ...(cwd !== undefined ? { cwd } : {}), windowsHide: true, env: gitEnv(), encoding: 'utf8' }, (error, stdout) =>
        resolve(error === null ? stdout : null),
      );
    });
  }

  private async run(args: readonly string[], onLine: (line: string) => void, cwd?: string): Promise<GitRun> {
    const program = (await this.program()).trim() || 'git';
    let child: ChildProcess;
    try {
      child = spawn(program, [...args], {
        ...(cwd !== undefined ? { cwd } : {}),
        windowsHide: true,
        env: gitEnv(),
        stdio: ['ignore', 'ignore', 'pipe'],
      });
    } catch (error) {
      return { done: Promise.resolve({ ok: false, detail: error instanceof Error ? error.message : String(error) }), cancel: () => undefined };
    }
    let last = '';
    let cancelled = false;
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      for (const line of chunk.split(/[\r\n]+/)) {
        const text = line.trim();
        if (text !== '') {
          last = text;
          onLine(text);
        }
      }
    });
    const done = new Promise<GitOutcome>((resolve) => {
      child.on('error', (error) => resolve({ ok: false, detail: error.message }));
      child.on('close', (code) => {
        if (code === 0) {
          resolve({ ok: true });
        } else {
          resolve({ ok: false, detail: cancelled ? 'Cancelled.' : last || `git exited with code ${String(code)}.` });
        }
      });
    });
    return {
      done,
      cancel: () => {
        cancelled = true;
        killTree(child);
      },
    };
  }
}

/**
 * One overall percentage from git's progress lines: receiving objects counts for 0–90,
 * resolving deltas for 90–100; any other line is not progress (null).
 */
export function clonePercent(line: string): number | null {
  const receiving = /Receiving objects:\s+(\d{1,3})%/.exec(line);
  if (receiving !== null) {
    return Math.min(90, Math.round(Number(receiving[1]) * 0.9));
  }
  const resolving = /Resolving deltas:\s+(\d{1,3})%/.exec(line);
  if (resolving !== null) {
    return Math.min(100, 90 + Math.round(Number(resolving[1]) / 10));
  }
  return null;
}

/** The repository's name a URL names: its last path segment without `.git` (`…/lariscus.git` → `lariscus`). */
export { repositoryNameOf } from '../../shared/workspace-location';

/**
 * Two URLs naming the same repository: host and path count, not how it is reached (`https://host/x/app`,
 * `git@host:x/app.git`), who signs in, case, a trailing slash or `.git`.
 */
export function sameRepositoryUrl(a: string, b: string): boolean {
  const [one, other] = [addressOf(a), addressOf(b)];
  // The port of ssh and that of https differ on one host; two of the same kind are two servers.
  return one.place === other.place && (one.scheme !== other.scheme || one.port === other.port);
}

interface RepositoryAddress {
  readonly place: string;
  readonly scheme: string;
  readonly port: string;
}

function addressOf(url: string): RepositoryAddress {
  const plain = url.trim().toLowerCase().replace(/\\/g, '/').replace(/\/+$/, '').replace(/\.git$/, '');
  const full = /^([a-z][a-z0-9+.-]*):\/\/(?:[^@/]*@)?([^/:]*)(?::(\d+))?\/*(.*)$/.exec(plain);
  // `host:path`; one letter before the colon is a drive.
  const short = full === null ? /^(?:[^@/]*@)?([^/:]{2,}):\/*(.*)$/.exec(plain) : null;
  if (short !== null) {
    return { place: `${short[1]}/${short[2]}`, scheme: 'ssh', port: '' };
  }
  return full === null ? { place: plain, scheme: '', port: '' } : { place: `${full[2]}/${full[4]}`, scheme: full[1]!, port: full[3] ?? '' };
}
