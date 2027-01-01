import * as http from 'node:http';

/** A repository: its tags and branches stand for commits, a commit holds text files by their paths. */
export interface FakeRepository {
  readonly tags: Record<string, string>;
  readonly commits: Record<string, Record<string, string>>;
}

/**
 * GitHub on this computer: the calls Drey makes of it, answered from `repositories` (by `owner/name`), which a spec may
 * change while it runs. Drey is led here by {@link launchEnv}, so nothing leaves the machine.
 */
export class FakeGithub {
  private server: http.Server | null = null;

  constructor(
    private readonly port: number,
    readonly repositories: Record<string, FakeRepository>,
  ) {}

  /** For `test.use({ launchEnv })`. */
  get launchEnv(): Record<string, string> {
    return { DREY_GITHUB_API_URL: `http://127.0.0.1:${this.port}/api`, DREY_GITHUB_RAW_URL: `http://127.0.0.1:${this.port}/raw` };
  }

  async start(): Promise<void> {
    this.server = http.createServer((request, response) => {
      const [kind, ...parts] = new URL(request.url ?? '/', 'http://localhost').pathname.split('/').filter((part) => part !== '').map(decodeURIComponent);
      const answer = kind === 'api' ? this.api(parts.slice(1)) : this.file(parts);
      response.writeHead(answer === undefined ? 404 : 200);
      response.end(typeof answer === 'string' ? answer : JSON.stringify(answer ?? {}));
    });
    await new Promise<void>((resolve) => this.server!.listen(this.port, '127.0.0.1', resolve));
  }

  async stop(): Promise<void> {
    await new Promise((resolve) => (this.server === null ? resolve(null) : this.server.close(resolve)));
  }

  private api([owner, name, what, ...rest]: readonly string[]): unknown {
    const repository = this.repositories[`${owner}/${name}`];
    const commit = rest.at(-1) ?? '';
    if (what === 'tags') {
      return repository && Object.entries(repository.tags).map(([tag, sha]) => ({ name: tag, commit: { sha } }));
    }
    if (what === 'commits') {
      const sha = repository?.tags[commit];
      return sha && { sha, commit: { tree: { sha } } };
    }
    const files = repository?.commits[commit];
    return files && { truncated: false, tree: Object.entries(files).map(([path, text]) => ({ path, type: 'blob', mode: '100644', size: Buffer.byteLength(text) })) };
  }

  private file([owner, name, commit = '', ...path]: readonly string[]): string | undefined {
    return this.repositories[`${owner}/${name}`]?.commits[commit]?.[path.join('/')];
  }
}
