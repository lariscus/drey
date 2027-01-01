import type { GithubTag, TreeEntry } from '../../../shared/agent-plugins';
import { cappedBody } from '../../../shared/capped-body';
import { GithubError, type GithubClient, type GithubRepo } from './github-client';

export interface HttpGithubOptions {
  /** The address of the API and that of the files, which do not count against the 60 requests an hour the API allows. */
  readonly apiBase?: string;
  readonly rawBase?: string;
  readonly fetch?: typeof fetch;
}

/** A server that took the request and then says nothing holds the page no longer than this. */
const TIMEOUT_MS = 30_000;

type Json = Record<string, unknown>;

const segments = (path: string): string => path.split('/').map(encodeURIComponent).join('/');
const placeOf = ({ owner, repo }: GithubRepo): string => `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
const objectOf = (value: unknown): Json => (typeof value === 'object' && value !== null ? (value as Json) : {});

/** GitHub over the internet, without a token and so public repositories only. */
export class HttpGithubClient implements GithubClient {
  private readonly api: string;
  private readonly raw: string;
  private readonly fetch: typeof fetch;

  constructor({ apiBase = 'https://api.github.com', rawBase = 'https://raw.githubusercontent.com', fetch: given }: HttpGithubOptions = {}) {
    this.api = apiBase.replace(/\/+$/, '');
    this.raw = rawBase.replace(/\/+$/, '');
    this.fetch = given ?? ((input, init) => fetch(input, init));
  }

  async commitOf(repo: GithubRepo, ref: string): Promise<{ readonly sha: string; readonly tree: string }> {
    const body = objectOf(await this.ask(`/repos/${placeOf(repo)}/commits/${encodeURIComponent(ref)}`));
    const tree = objectOf(objectOf(body['commit'])['tree'])['sha'];
    if (typeof body['sha'] !== 'string' || typeof tree !== 'string') {
      throw new GithubError('unreachable', `GitHub's answer for ${ref} holds no commit`);
    }
    return { sha: body['sha'], tree };
  }

  async treeOf(repo: GithubRepo, tree: string): Promise<{ readonly entries: readonly TreeEntry[]; readonly truncated: boolean }> {
    const body = objectOf(await this.ask(`/repos/${placeOf(repo)}/git/trees/${encodeURIComponent(tree)}?recursive=1`));
    const entries = (Array.isArray(body['tree']) ? body['tree'] : []).map(objectOf).flatMap(({ path, type, mode, size }): TreeEntry[] =>
      typeof path === 'string' ? [{ path, kind: type !== 'blob' ? 'other' : mode === '120000' ? 'link' : 'file', size: typeof size === 'number' ? size : 0 }] : [],
    );
    return { entries, truncated: body['truncated'] === true };
  }

  async fileOf(repo: GithubRepo, commit: string, path: string, max: number): Promise<Uint8Array | null> {
    return this.answered(path, async () => cappedBody(await this.get(`${this.raw}/${placeOf(repo)}/${encodeURIComponent(commit)}/${segments(path)}`), max));
  }

  async tagsOf(repo: GithubRepo): Promise<readonly GithubTag[]> {
    const body = await this.ask(`/repos/${placeOf(repo)}/tags?per_page=100`);
    return (Array.isArray(body) ? body : []).map(objectOf).flatMap(({ name, commit }) => {
      const { sha } = objectOf(commit);
      return typeof name === 'string' && typeof sha === 'string' ? [{ name, commit: sha }] : [];
    });
  }

  private ask(path: string): Promise<unknown> {
    return this.answered(path, async () => (await this.get(`${this.api}${path}`, { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' })).json());
  }

  /** An answer that breaks off, or does not read, is none. */
  private async answered<T>(what: string, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      throw error instanceof GithubError ? error : new GithubError('unreachable', `${what}: ${String(error)}`);
    }
  }

  private async get(url: string, headers: Record<string, string> = {}): Promise<Response> {
    const response = await this.fetch(url, { headers: { 'user-agent': 'Drey', ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.ok) {
      return response;
    }
    const said = `GitHub answered ${response.status} for ${url}`;
    if (response.status === 404 || response.status === 422) {
      throw new GithubError('not-found', said);
    }
    throw new GithubError(response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0') ? 'busy' : 'unreachable', said);
  }
}
