import type { GithubTag, TreeEntry } from '../../shared/agent-plugins';
import { GithubError, type GithubClient, type GithubRepo } from './github';

/** GitHub as a spec sees it: one repository, `acme/skills`, whose tags and branches stand for commits of text files. */
export class FakeGithub implements GithubClient {
  /** By the commit, then by the path. A text that is an array of numbers is the bytes. */
  readonly commits: Record<string, Record<string, string | readonly number[]>> = {};
  readonly refs: Record<string, string> = {};
  readonly links: string[] = [];
  readonly calls: string[] = [];
  down: GithubError | null = null;

  release(tag: string, commit: string, files: Record<string, string | readonly number[]>): void {
    this.commits[commit] = files;
    this.refs[tag] = commit;
  }

  async commitOf(repo: GithubRepo, ref: string): Promise<{ readonly sha: string; readonly tree: string }> {
    const sha = this.asked(repo, `commit ${ref}`).refs[ref];
    return sha === undefined ? Promise.reject(new GithubError('not-found', ref)) : { sha, tree: sha };
  }

  async treeOf(repo: GithubRepo, tree: string): Promise<{ readonly entries: readonly TreeEntry[]; readonly truncated: boolean }> {
    const files = Object.entries(this.asked(repo, `tree ${tree}`).commits[tree]!);
    return { truncated: false, entries: [...files.map(([path, text]) => ({ path, kind: 'file' as const, size: text.length })), ...this.links.map((path) => ({ path, kind: 'link' as const, size: 1 }))] };
  }

  async fileOf(repo: GithubRepo, commit: string, path: string): Promise<Uint8Array> {
    const text = this.asked(repo, `file ${commit} ${path}`).commits[commit]![path]!;
    return typeof text === 'string' ? new TextEncoder().encode(text) : Uint8Array.from(text);
  }

  async tagsOf(repo: GithubRepo): Promise<readonly GithubTag[]> {
    return Object.entries(this.asked(repo, 'tags').refs).flatMap(([name, commit]) => (name.startsWith('v') ? [{ name, commit }] : []));
  }

  private asked({ owner, repo }: GithubRepo, call: string): this {
    this.calls.push(call);
    if (this.down !== null) {
      throw this.down;
    }
    if (`${owner}/${repo}` !== 'acme/skills') {
      throw new GithubError('not-found', repo);
    }
    return this;
  }
}
