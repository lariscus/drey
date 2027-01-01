import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream, realpathSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { constants, setPriority } from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { killTree } from '../../../shared/node/process-tree';
import { awakeTimeout } from './awake-timeout';
import { BATCH_FORMAT, headOf, MOST_BYTES } from './batch-reader';
import type { ComparedTrees } from './change';
import type { GitChange, Rename } from './compare';
import { languagesOf, type CodeFactsFiles } from './code-facts-files';
import { KEPT_FACTS_DAMAGED } from './facts';
import { foreignCode, foreignInput } from './foreign-files';
import { readOnlyGit } from './read-only-git';
import { isExcludedCode, isProductFile, isUnreadProductCode, isWanted } from './tree-files';
import { ReadingFailed } from './reading-failed';

/** The largest tree tried took 1.6 GB; the program ends itself above this. */
const MEMORY_MB = 3072;
const LIMIT_MINUTES = 10;
const GIT_OUTPUT = 128 * 1024 * 1024;
const ERROR_KEEP = 4096;
/** A file that only became executable, or is no longer: it reads as before. */
const ONLY_MODE = /^:100\d+ 100\d+ ([0-9a-f]+) \1 M$/;

/** What a start gets from outside: the stop, and who wants to know the process. */
export interface ReadingStart {
  readonly signal: AbortSignal;
  readonly onSpawn: (pid: number) => void;
}

/** The files of one commit the program needs. */
export interface TreeListing {
  readonly commit: string;
  /** One `<id> <path>` per line. */
  readonly files: readonly string[];
  /** There is code of the product among them. */
  readonly hasCode: boolean;
  /** Product code nobody here reads: files of another language, and repositories inside this one (`<path>/`). */
  readonly unread: readonly string[];
  /** The paths of all TypeScript and JavaScript that is not read, tests and scripts included. */
  readonly excluded: readonly string[];
}

interface Job extends ReadingStart {
  readonly args: readonly string[];
  readonly reads: readonly string[];
  /** Goes in before `input`. */
  readonly head?: string;
  readonly input: NodeJS.ReadableStream | string;
  readonly output: NodeJS.WritableStream;
}

/**
 * Starts the program that reads code facts. The code may come from an agent, so it is only ever read: git hands its files
 * over as bytes, without a checkout, a filter or a hook, and the program holds them in memory. It runs with Node's
 * permission model: it may read its own code, the TypeScript that ships with it and the kept facts, it writes no file
 * and starts no other program. Its environment holds nothing of the host's.
 *
 * Nothing starts by itself. Reading a large tree takes seconds and more than a gigabyte: when it may run, how many at
 * once and what is kept of it is the caller's part.
 */
export class CodeFactsProgram {
  constructor(
    private readonly files: CodeFactsFiles,
    private readonly limitMs = LIMIT_MINUTES * 60_000,
  ) {}

  /** The commits the work of a branch lies between: its tip, and where it left the branch it goes to. Null = no such branch. */
  async spanOf(repo: string, branch: string, into: string): Promise<{ readonly tip: string; readonly base: string } | null> {
    const tip = await this.commitOf(repo, `refs/heads/${branch}`);
    const targets = (await Promise.all([`refs/heads/${into}`, `refs/remotes/origin/${into}`].map((ref) => this.commitOf(repo, ref)))).filter((commit) => commit !== null);
    if (tip === null || targets.length === 0) {
      return null;
    }
    const base = await this.git(repo, ['merge-base', tip, ...targets]).then((text) => text.trim(), () => '');
    return base === '' ? null : { tip, base };
  }

  /** What of a commit is to be read; asked before anything heavy starts. */
  async listingOf(repo: string, commit: string): Promise<TreeListing> {
    const listing = await this.git(repo, ['ls-tree', '-r', '-l', '-z', commit]);
    const lines = listing.split('\0');
    const blobs = lines.flatMap((line) => {
      const [, mode = '', id = '', size = '', name = ''] = /^(\d+) blob ([0-9a-f]+) +(\d+)\t(.+)$/.exec(line) ?? [];
      return mode.startsWith('100') ? [{ id, name, size: Number(size) }] : []; // no links: they lead anywhere
    });
    const inside = lines.flatMap((line) => (/^160000 commit [^\t]+\t(.+)$/.exec(line) ?? []).slice(1).map((name) => `${name}/`));
    const languages = languagesOf(this.files);
    const isUnreadForeign = (name: string): boolean => foreignCode(name) !== null && isProductFile(name) && !languages.includes(foreignCode(name)!);
    const files = blobs.filter(({ name }) => isWanted(name) && (foreignInput(name) === null || languages.includes(foreignInput(name)!)));
    const bytes = files.reduce((sum, { size }) => sum + size, 0);
    if (bytes > MOST_BYTES) {
      throw new ReadingFailed('too-large', `${Math.round(bytes / 1e6)} MB of source`);
    }
    return { commit, files: files.map(({ id, name }) => `${id} ${name}\n`), hasCode: files.some(({ name }) => isProductFile(name)), unread: [...blobs.map(({ name }) => name), ...inside].filter((name) => isUnreadProductCode(name) || isUnreadForeign(name)), excluded: blobs.map(({ name }) => name).filter(isExcludedCode) };
  }

  /** The facts of one commit into `file`. */
  async read(repo: string, { commit, files, excluded }: TreeListing, file: string, start: ReadingStart): Promise<void> {
    const objects = spawn('git', ['-C', repo, 'cat-file', `--batch=${BATCH_FORMAT}`], { env: readOnlyGit(), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    objects.on('error', () => undefined); // the program then reads an input that ends too early, and says so
    objects.stdin.on('error', () => undefined);
    objects.stdin.end(files.join(''));
    const draft = `${file}.${commit.slice(0, 8)}.tmp`;
    try {
      await this.run({ ...start, args: ['read', this.files.typescript, String(files.length), this.files.readers ?? ''], reads: [this.files.typescript, ...languagesOf(this.files).map((language) => path.join(this.files.readers!, language))], head: headOf(excluded), input: objects.stdout, output: createWriteStream(draft) });
      await rename(draft, file);
    } finally {
      objects.kill();
      await rm(draft, { force: true });
    }
  }

  /** What changed between two commits whose facts lie in files. */
  async compare(repo: string, before: { readonly commit: string; readonly file: string }, after: { readonly commit: string; readonly file: string }, start: ReadingStart): Promise<ComparedTrees> {
    const change = await this.changeOf(repo, before.commit, after.commit);
    const chunks: Buffer[] = [];
    const output = new Writable({ write: (chunk: Buffer, _encoding, done) => (chunks.push(chunk), done()) });
    await this.run({ ...start, args: ['compare', before.file, after.file], reads: [before.file, after.file], input: JSON.stringify(change), output });
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as ComparedTrees;
  }

  /** What git says of the two trees: `:<mode> <mode> <id> <id> <status>`, then one path, or two of a rename. */
  private async changeOf(repo: string, before: string, after: string): Promise<GitChange> {
    const text = await this.git(repo, ['diff-tree', '-r', '-z', '--raw', '-M50%', '-l3000', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none', before, after]);
    const words = text.split('\0');
    const renames: Rename[] = [];
    const paths: string[] = [];
    for (let i = 0; i + 1 < words.length; ) {
      const head = words[i] ?? '';
      const moved = / [RC]\d*$/.test(head);
      const [from = '', to = ''] = [words[i + 1], words[i + (moved ? 2 : 1)]];
      if (moved) {
        renames.push([from, to]);
      }
      if (!ONLY_MODE.test(head)) {
        paths.push(...new Set([from, to].map((path) => (/\b160000\b/.test(head) ? `${path}/` : path)))); // 160000: a repository inside this one
      }
      i += moved ? 3 : 2;
    }
    return { renames, paths };
  }

  private commitOf(repo: string, ref: string): Promise<string | null> {
    return this.git(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).then((text) => text.trim() || null, () => null);
  }

  private git(repo: string, args: readonly string[]): Promise<string> {
    return new Promise((resolve, reject) => {
      execFile('git', ['-c', 'core.quotepath=false', '-C', repo, ...args], { env: readOnlyGit(), windowsHide: true, maxBuffer: GIT_OUTPUT, timeout: 120_000 }, (error, stdout) => {
        if (error === null) {
          resolve(stdout);
        } else {
          reject(new ReadingFailed('git', ''));
        }
      });
    });
  }

  private run(job: Job): Promise<void> {
    const reads = [...this.files.reads, path.dirname(this.files.script), ...job.reads].flatMap((folder) => [folder, realOf(folder)]);
    const options = ['--permission', `--max-old-space-size=${MEMORY_MB}`, ...[...new Set(reads)].map((folder) => `--allow-fs-read=${folder}`)];
    const child = spawn(process.execPath, [...options, this.files.script, ...job.args], { env: bareEnv(), windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] });
    if (child.pid !== undefined) {
      lowerPriority(child.pid);
      job.onSpawn(child.pid);
    }
    child.stdin.on('error', () => undefined); // it ended before it had read everything; its exit says why
    child.stdin.write(job.head ?? '');
    if (typeof job.input === 'string') {
      child.stdin.end(job.input);
    } else {
      job.input.pipe(child.stdin);
    }
    return this.ended(child, job, child.stdout.pipe(job.output));
  }

  private ended(child: ChildProcess, { signal }: ReadingStart, output: NodeJS.WritableStream): Promise<void> {
    return new Promise((resolve, reject) => {
      let said = '';
      let why: ReadingFailed | null = null;
      child.stderr?.on('data', (chunk: Buffer) => (said = `${said}${chunk.toString('utf8')}`.slice(-ERROR_KEEP)));
      const end = (reason: ReadingFailed): void => {
        why ??= reason;
        killTree(child, { signal: 'SIGKILL' });
      };
      const onStop = (): void => end(new ReadingFailed('stopped', ''));
      const cancelLimit = awakeTimeout(this.limitMs, () => end(new ReadingFailed('too-long', `${this.limitMs / 60_000} minutes`)));
      const over = (failure: ReadingFailed | null): void => {
        cancelLimit();
        signal.removeEventListener('abort', onStop);
        if (failure === null) {
          resolve();
        } else {
          reject(failure);
        }
      };
      signal.addEventListener('abort', onStop, { once: true });
      if (signal.aborted) {
        onStop();
      }
      child.on('error', () => over(why ?? new ReadingFailed('failed', '')));
      output.on('error', () => end(new ReadingFailed('failed', '')));
      const written = new Promise<void>((done) => output.once('close', done).once('finish', done));
      child.on('close', (code) => void (code === 0 && why === null ? written.then(() => over(null)) : over(why ?? failureOf(said, code))));
    });
  }
}

function failureOf(said: string, code: number | null): ReadingFailed {
  if (/heap out of memory|Allocation failed/i.test(said)) {
    return new ReadingFailed('too-large', `more than ${MEMORY_MB} MB of memory`);
  }
  const own = /^code-facts: (.*)$/m.exec(said)?.[1] ?? '';
  if (own.startsWith(KEPT_FACTS_DAMAGED)) {
    return new ReadingFailed('damaged-facts', '');
  }
  return own.startsWith('parts-of-code.yaml') ? new ReadingFailed('parts-file', own) : new ReadingFailed('failed', `the program ended with ${code === null ? 'a signal' : `code ${code}`}`);
}

function realOf(folder: string): string {
  try {
    return realpathSync(folder);
  } catch {
    return folder;
  }
}

/** Nothing of the host's environment; Windows adds the few names every program gets. */
const bareEnv = (): NodeJS.ProcessEnv => ({ ELECTRON_RUN_AS_NODE: '1', ...(process.env['SystemRoot'] === undefined ? {} : { SystemRoot: process.env['SystemRoot'] }) });

function lowerPriority(pid: number): void {
  try {
    setPriority(pid, constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // it runs at the usual priority
  }
}
