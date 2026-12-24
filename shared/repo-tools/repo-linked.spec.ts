import { describe, expect, it } from 'vitest';
import { LinkedFileRefusal } from '../../packages/workspace/src/deny/linked-file';
import { RepoTools } from './repo-tools';
import type { RepoHost, RepoRef } from './types';

const REPO: RepoRef = { name: 'game', root: 'C:/work/game' };
const LINKED = 'C:/work/game/notes.txt';

/**
 * D-337: `notes.txt` is a second name of a secret (a hard link a crew run made); the host reports two
 * names for it and refuses to read it (`NodeRepoHost` over `readSingleLinkHead`). `src/a.ts` has one name.
 */
function host(): RepoHost {
  const files: Record<string, { text: string; links: number }> = {
    [LINKED]: { text: 'TOKEN=hunter2\n', links: 2 },
    'C:/work/game/src/a.ts': { text: 'const TOKEN = read();\n', links: 1 },
  };
  return {
    git: (_root, args) =>
      Promise.resolve({
        code: 0,
        stdout: args.includes('grep') ? 'notes.txt:1:TOKEN=hunter2\nsrc/a.ts:1:const TOKEN = read();\n' : '',
        stderr: '',
      }),
    stat: (abs) => Promise.resolve(abs in files ? { size: files[abs]!.text.length, file: true, links: files[abs]!.links } : null),
    realpath: (abs) => (abs in files || abs === REPO.root ? Promise.resolve(abs) : Promise.reject(new Error('ENOENT'))),
    readHead: (abs, max) =>
      files[abs]!.links > 1 ? Promise.reject(new LinkedFileRefusal()) : Promise.resolve(new TextEncoder().encode(files[abs]!.text).slice(0, max)),
  };
}

const run = (name: string, args: Record<string, unknown>): Promise<string> => new RepoTools(host()).run(name, JSON.stringify(args), [REPO]);

describe('the repository tools and a hard link (D-337)', () => {
  it('repo_read refuses the linked file with the reason', async () => {
    const text = await run('repo_read', { path: 'notes.txt' });
    expect(text).toBe(
      'Error: notes.txt is not read: it has more than one name on disk (a hard link), and its other names cannot be checked against the read deny list.',
    );
  });

  it('repo_grep leaves its lines out and says that such files are not searched', async () => {
    const text = await run('repo_grep', { query: 'TOKEN' });
    expect(text).not.toContain('hunter2');
    expect(text).toContain('src/a.ts:1: const TOKEN = read();');
    expect(text).toContain('[files with more than one name on disk (hard links) are not searched]');
  });

  it('reads a file with one name as before', async () => {
    expect(await run('repo_read', { path: 'src/a.ts' })).toContain('const TOKEN = read();');
  });
});
