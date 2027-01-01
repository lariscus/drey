import type { GithubPlace, GithubTag, TreeEntry } from '../../../shared/agent-plugins';

export type GithubRepo = Pick<GithubPlace, 'owner' | 'repo'>;

/** What Drey asks of GitHub about a repository. A failure is a {@link GithubError}. */
export interface GithubClient {
  commitOf(repo: GithubRepo, ref: string): Promise<{ readonly sha: string; readonly tree: string }>;
  treeOf(repo: GithubRepo, tree: string): Promise<{ readonly entries: readonly TreeEntry[]; readonly truncated: boolean }>;
  /** Null: it is larger than `max` bytes. */
  fileOf(repo: GithubRepo, commit: string, path: string, max: number): Promise<Uint8Array | null>;
  tagsOf(repo: GithubRepo): Promise<readonly GithubTag[]>;
}

/** `not-found`: also a private repository, which GitHub does not tell apart. `busy`: no more requests this hour. */
export class GithubError extends Error {
  constructor(
    readonly reason: 'not-found' | 'busy' | 'unreachable',
    message: string,
  ) {
    super(message);
    this.name = 'GithubError';
  }
}
