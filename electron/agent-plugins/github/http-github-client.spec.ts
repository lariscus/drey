import { describe, expect, it, vi } from 'vitest';
import { HttpGithubClient } from './http-github-client';

const REPO = { owner: 'acme', repo: 'skills' };
const json = (body: unknown, init: ResponseInit = {}): Response => new Response(JSON.stringify(body), { status: 200, ...init });

/** A `fetch` that answers by the address; no request leaves the process. */
function client(routes: Record<string, () => Response>) {
  const fetch = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => routes[String(input)]?.() ?? json({}, { status: 404 }));
  return { fetch, github: new HttpGithubClient({ apiBase: 'https://api.test/', rawBase: 'https://raw.test', fetch }) };
}

describe('GitHub over the internet', () => {
  it('reads a commit, its tree with the links told apart, a file of that commit and the tags, and gives no token', async () => {
    const { fetch, github } = client({
      'https://api.test/repos/acme/skills/commits/release%2F1': () => json({ sha: 'c1', commit: { tree: { sha: 't1' } } }),
      'https://api.test/repos/acme/skills/git/trees/t1?recursive=1': () => json({ tree: [{ path: 'a/SKILL.md', type: 'blob', mode: '100644', size: 3 }, { path: 'a/up', type: 'blob', mode: '120000', size: 9 }, { path: 'a', type: 'tree' }, { bogus: 1 }], truncated: false }),
      'https://raw.test/acme/skills/c1/a/my%20file.md': () => new Response('hey'),
      'https://api.test/repos/acme/skills/tags?per_page=100': () => json([{ name: 'v1.4', commit: { sha: 'c4' } }, { name: 'v1.5' }, {}]),
    });
    expect(await github.commitOf(REPO, 'release/1')).toEqual({ sha: 'c1', tree: 't1' });
    expect(await github.treeOf(REPO, 't1')).toEqual({ entries: [{ path: 'a/SKILL.md', kind: 'file', size: 3 }, { path: 'a/up', kind: 'link', size: 9 }, { path: 'a', kind: 'other', size: 0 }], truncated: false });
    expect(new TextDecoder().decode((await github.fileOf(REPO, 'c1', 'a/my file.md', 1024))!)).toBe('hey');
    expect(await github.tagsOf(REPO)).toEqual([{ name: 'v1.4', commit: 'c4' }]);
    expect(JSON.stringify(fetch.mock.calls.map(([, init]) => init?.headers))).not.toMatch(/authorization|cookie/i);
  });

  it('says why there is no answer, and gives up a file that is longer than GitHub said', async () => {
    const { github } = client({
      'https://api.test/repos/acme/skills/commits/limited': () => json({}, { status: 403, headers: { 'x-ratelimit-remaining': '0' } }),
      'https://api.test/repos/acme/skills/commits/busy': () => json({}, { status: 503 }),
      'https://api.test/repos/acme/skills/commits/odd': () => json({ message: 'odd' }),
      'https://api.test/repos/acme/skills/commits/broken': () => new Response('<html>'),
      'https://raw.test/acme/skills/c1/big': () => new Response('0123456789'),
    });
    const reasonOf = (ref: string): Promise<unknown> => github.commitOf(REPO, ref).catch((error: { reason: string }) => error.reason);
    expect(await Promise.all(['gone', 'limited', 'busy', 'odd', 'broken'].map(reasonOf))).toEqual(['not-found', 'busy', 'unreachable', 'unreachable', 'unreachable']);
    const offline = new HttpGithubClient({ fetch: async () => Promise.reject(new Error('ECONNREFUSED')) });
    await expect(offline.tagsOf(REPO)).rejects.toMatchObject({ reason: 'unreachable', message: expect.stringContaining('ECONNREFUSED') });
    expect(await github.fileOf(REPO, 'c1', 'big', 4)).toBeNull();
  });
});
