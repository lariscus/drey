import { spawn, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { gitEnv } from '../../shared/node/git-env';
import { killTree, WAITED_KILL } from '../../shared/node/process-tree';

/** The run was stopped by a press or by the end of Drey; nobody has to be told. */
export class Stopped extends Error {}

export interface ListRepositoryDeps {
  readonly address: string;
  /** Drey's own folder for this; its content is deleted before and after each use. */
  readonly folder: string;
  readonly program: () => Promise<string>;
}

const LIST = 'plugins.json';
const MOST_LIST_BYTES = 1024 * 1024;
/** Often enough for a bar that moves. */
const WATCH_MS = 250;
/** Longer than any commit name or path answer Git gives here. */
const MOST_ANSWER_BYTES = 64 * 1024;

/**
 * No question of Git's or of a sign-in helper's may come up: who has no access gets no card, not a window.
 * An empty `GIT_ASKPASS` also takes the place of a program for questions from Git's settings.
 */
const NO_QUESTIONS = { GIT_ASKPASS: '', SSH_ASKPASS: '', GCM_INTERACTIVE: 'never', GCM_GUI_PROMPT: '0' };

/** A connection that brings nothing for a minute is dead; without this Git would wait for it for good. */
const DEAD_CONNECTION = ['-c', 'http.lowSpeedLimit=1', '-c', 'http.lowSpeedTime=60'];

/**
 * The repository with the publisher's list and packages, read with the user's own Git and the sign-in it has. Drey sees
 * no name, password or token. One use after the other: `open`, `package`, `clear`; `stop` ends the one that runs.
 */
export class ListRepository {
  private child: ChildProcess | null = null;
  private stopped = false;

  constructor(private readonly deps: ListRepositoryDeps) {}

  /** The text of the list. Only the newest commit and the names of its files come over, and of the files this one. */
  async open(): Promise<string> {
    this.stopped = false;
    await this.clear();
    await fs.promises.mkdir(path.dirname(this.deps.folder), { recursive: true });
    await this.git(['clone', '--bare', '--depth', '1', '--filter=blob:none', '--no-tags', '--template=', '--', this.deps.address, this.deps.folder]);
    return (await this.inside(['cat-file', 'blob', `HEAD:${LIST}`], MOST_LIST_BYTES)).toString('utf8');
  }

  /** A file of the commit that `open` read, at most `size` bytes of it. */
  async package(file: string, size: number, onLoaded: (bytes: number) => void): Promise<Buffer> {
    const wanted = (await this.inside(['rev-parse', `HEAD:${file}`])).toString('utf8').trim();
    // Git's own progress counts objects, and this is one. The file it writes meanwhile says how much is here.
    const watch = setInterval(() => void this.arrived().then((bytes) => bytes > 0 && onLoaded(bytes)), WATCH_MS);
    try {
      await this.inside(['-c', 'fetch.negotiationAlgorithm=noop', 'fetch', '--no-tags', '--no-write-fetch-head', '--recurse-submodules=no', '--filter=blob:none', 'origin', wanted]);
    } finally {
      clearInterval(watch);
    }
    return this.inside(['cat-file', 'blob', wanted], size);
  }

  /** The bytes of the pack Git is receiving; 0 while there is none. */
  private async arrived(): Promise<number> {
    const packs = path.join(this.deps.folder, 'objects', 'pack');
    try {
      const names = (await fs.promises.readdir(packs)).filter((name) => name.startsWith('tmp_pack_'));
      const sizes = await Promise.all(names.map(async (name) => (await fs.promises.stat(path.join(packs, name))).size));
      return Math.max(0, ...sizes);
    } catch {
      return 0; // it has just got its final name
    }
  }

  clear(): Promise<void> {
    return fs.promises.rm(this.deps.folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }

  /** `last`: Drey ends, and what it started would outlive it. */
  stop(last = false): void {
    this.stopped = true;
    if (this.child !== null) {
      killTree(this.child, {}, last ? WAITED_KILL : undefined);
    }
  }

  private inside(args: readonly string[], most?: number): Promise<Buffer> {
    return this.git([`--git-dir=${this.deps.folder}`, ...args], most);
  }

  private async git(args: readonly string[], most = MOST_ANSWER_BYTES): Promise<Buffer> {
    const program = await this.deps.program();
    if (this.stopped) {
      throw new Stopped();
    }
    const child = spawn(program, [...DEAD_CONNECTION, ...args], { windowsHide: true, env: gitEnv(NO_QUESTIONS), stdio: ['ignore', 'pipe', 'pipe'] });
    this.child = child;
    const answer: Buffer[] = [];
    let length = 0;
    let last = '';
    child.stdout.on('data', (chunk: Buffer) => {
      length += chunk.length;
      if (length <= most) {
        answer.push(chunk);
      } else {
        killTree(child);
      }
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      last = chunk.split(/[\r\n]+/).filter((line) => line.trim() !== '').at(-1) ?? last;
    });
    const code = await new Promise<number | null>((resolve) => {
      child.on('error', (error) => {
        last = error.message;
        resolve(null);
      });
      child.on('close', resolve);
    });
    this.child = null;
    if (this.stopped) {
      throw new Stopped();
    }
    if (length > most) {
      throw new Error(`${args.at(-1)} is larger than ${most} bytes`);
    }
    if (code !== 0) {
      throw new Error(withoutSignIn(last) || `git ended with ${String(code)}`);
    }
    return Buffer.concat(answer);
  }
}

/** A line of Git's for the log. An address the user rewrites in his Git settings can carry a sign-in. */
export const withoutSignIn = (line: string): string => line.replace(/\/\/[^/\s]*@/g, '//');
