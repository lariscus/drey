import { execFile } from 'node:child_process';
import path from 'node:path';
import { BATCH_FORMAT, readBatch, readOnlyGit } from '../../code-facts/src';
import { CheckStopped } from './check-stopped';

/** The commits a change lies between. */
export interface Span {
  /** Where the branch goes to, as it is now. */
  readonly target: string;
  /** Where the branch left it: the change is measured from here. */
  readonly fork: string;
  readonly head: string;
}

interface Answer {
  readonly code: number;
  readonly output: Buffer;
  /** What git complained with, on one line. */
  readonly said: string;
}

const MOST_ANSWER = 512 * 1024 * 1024;
const ALL_COMMITS = 'Fetch all commits first: git fetch --unshallow, or a checkout with full depth.';

/** Asks git about commits. Nothing of the working tree is read and nothing is written. */
export class Repository {
  private constructor(
    /** The top of it: git names files from there. */
    readonly folder: string,
    /** Its history is cut off somewhere. */
    private readonly isShallow: boolean,
  ) {}

  static async open(folder: string): Promise<Repository> {
    const place = path.resolve(folder);
    const { code, output, said } = await askGit(place, ['rev-parse', '--is-bare-repository', '--is-shallow-repository']);
    if (code !== 0) {
      throw new CheckStopped('could_not_run', `Git reads no repository in ${place}: ${said}`);
    }
    const [isBare, isShallow] = linesOf(output);
    const top = isBare === 'true' ? place : linesOf((await askGit(place, ['rev-parse', '--show-toplevel'])).output)[0];
    return new Repository(top ?? place, isShallow === 'true');
  }

  /** In a history that is cut off, git can take an older commit for the fork. Only an end of the span itself is sure then. */
  async span(base: string, tip: string): Promise<Span> {
    const [target, head] = [await this.commitOf(base), await this.commitOf(tip)];
    const forks = linesOf((await askGit(this.folder, ['merge-base', '--all', target, head])).output);
    const [fork] = forks;
    if (this.isShallow && fork !== target && fork !== head) {
      throw new CheckStopped('not_proven', `The history of this clone is cut off, so nobody can tell where the branch began. ${ALL_COMMITS}`);
    }
    if (fork === head) {
      throw new CheckStopped('not_proven', `${tip} has no commit that ${base} does not have. Are the two the right way round?`);
    }
    if (fork === undefined) {
      throw new CheckStopped('not_proven', `${base} and ${tip} have no commit in common.`);
    }
    if (forks.length > 1) {
      throw new CheckStopped('not_proven', `${base} and ${tip} have several last commits in common. Merge ${base} into the branch first.`);
    }
    return { target, fork, head };
  }

  /** The files of a commit at a place and below it, by their paths. Links are left out: they lead anywhere. */
  async texts(commit: string, place: string, isWanted: (file: string) => boolean = () => true): Promise<ReadonlyMap<string, string>> {
    const files = (await this.entries(commit, place)).flatMap((line) => {
      const [, id, name] = /^100\d+ blob ([0-9a-f]+)\t(.+)$/s.exec(line) ?? [];
      return id !== undefined && name !== undefined && !name.includes('\n') && isWanted(name) ? [`${id} ${name}\n`] : [];
    });
    if (files.length === 0) {
      return new Map();
    }
    const { output } = await askGit(this.folder, ['cat-file', `--batch=${BATCH_FORMAT}`], files.join(''));
    try {
      return readBatch(output).texts;
    } catch {
      throw new CheckStopped('not_proven', `Git did not give the files of ${place}. A clone that leaves files out has to fetch them first.`);
    }
  }

  /** What a commit has at a place and below it, one `<mode> <type> <id>\t<path>` each. Whether a file can be executed is left out. */
  async entries(commit: string, place: string): Promise<readonly string[]> {
    const { code, output, said } = await askGit(this.folder, ['--literal-pathspecs', 'ls-tree', '-r', '-z', commit, '--', place]);
    if (code !== 0) {
      throw new CheckStopped('not_proven', `Git did not list ${place}: ${said}`);
    }
    return output.toString('utf8').split('\0').filter((line) => line !== '').map((line) => line.replace(/^100\d+/, '100644'));
  }

  private async commitOf(name: string): Promise<string> {
    const { code, output, said } = await askGit(this.folder, ['-c', 'core.warnAmbiguousRefs=true', 'rev-parse', '--verify', '--end-of-options', `${name}^{commit}`]);
    if (/is ambiguous/.test(said)) {
      throw new CheckStopped('not_proven', `${name} means several things here, such as a tag and a branch. Name the one in full: refs/heads/<name>, refs/remotes/origin/<name> or refs/tags/<name>.`);
    }
    const [commit] = linesOf(output);
    if (code !== 0 || commit === undefined) {
      throw new CheckStopped('not_proven', `This clone has no commit ${name}. ${this.isShallow ? ALL_COMMITS : 'Fetch it first; a branch of the server is called origin/<name>.'}`);
    }
    return commit;
  }
}

const linesOf = (output: Buffer): readonly string[] => output.toString('utf8').split(/\r?\n/).filter((line) => line !== '');

function askGit(folder: string, args: readonly string[], input = ''): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const options = { env: readOnlyGit(), windowsHide: true, maxBuffer: MOST_ANSWER, timeout: 120_000, encoding: 'buffer' } as const;
    const git = execFile('git', ['-C', folder, ...args], options, (error, output, complaint) => {
      if (error !== null && typeof error.code !== 'number') {
        reject(new CheckStopped('could_not_run', error.code === 'ENOENT' ? 'Git was not found.' : 'Git gave no answer.'));
      } else {
        resolve({ code: typeof error?.code === 'number' ? error.code : 0, output, said: linesOf(complaint).join(' ') });
      }
    });
    git.stdin?.on('error', () => undefined); // it ended before it had read everything; its answer says why
    git.stdin?.end(input);
  });
}
