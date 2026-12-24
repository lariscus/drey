import { describe, expect, it } from 'vitest';
import type { PiaAccess } from '../../packages/workspace/src/index';
import { RepoTools, type RepoHost, type RepoRef } from '../../shared/repo-tools';
import { piaForReader } from '../../shared/vault-tools';
import { releasedRepoTools } from './released-repo-tools';

/**
 * `ctx.repoTools` (SDK 1.194): the base's repository tools for a turn a plugin runs itself, over the repositories
 * the one read point releases to the reader (ADR-0141). The one implementation, its gate and its deny list answer.
 */

const FILES: Record<string, string> = { 'C:/work/game/src/a.ts': 'export const a = 1;', 'C:/work/game/.env': 'KEY=1', 'C:/work/vault/src/b.ts': 'export const b = 2;', 'C:/work/game/ops/deploy.sh': 'rm -rf', 'C:/work/legacy/src/c.ts': 'export const c = 3;' };

const host: RepoHost = {
  git: () => Promise.resolve({ code: 0, stdout: '', stderr: '' }),
  stat: (abs) => Promise.resolve(abs in FILES ? { size: FILES[abs]!.length, file: true } : null),
  realpath: (abs) => Promise.resolve(abs),
  readHead: (abs, max) => Promise.resolve(new TextEncoder().encode(FILES[abs] ?? '').slice(0, max)),
};

/** The owner's lists: `game` on no list with `game/ops` on Deny, `vault` on Private, `legacy` on Deny. */
const OWNED: PiaAccess = { default: 'ask', sources: { vault: 'local', legacy: 'none' }, folders: { 'game/ops': 'none' } };

/** The workspace's repositories as `workspaceRepositories` hands them: each with the right as the reader reads it. */
function repositories(mayReadPrivate: boolean, owned: PiaAccess = OWNED): RepoRef[] {
  const pia = piaForReader(owned, mayReadPrivate);
  return [
    { name: 'game', root: 'C:/work/game', access: { source: 'game', pia } },
    { name: 'vault', root: 'C:/work/vault', access: { source: 'vault', pia }, private: true },
    { name: 'legacy', root: 'C:/work/legacy', access: { source: 'legacy', pia } },
  ];
}

/** The host's own answer on the reader: the connection's flag, off for a `-cloud` model. */
function context(owned: PiaAccess = OWNED, flag = false, pluginId = 'tickets') {
  return releasedRepoTools({ tools: new RepoTools(host), repositories: (reads = false) => repositories(reads, owned) }, (model) => flag && model !== 'glm-cloud', pluginId);
}

const read = (path: string, repo = 'game', flag = false) => context(OWNED, flag).run({ name: 'repo_read', argsJson: JSON.stringify({ repo, path }) });

describe('ctx.repoTools (SDK 1.194)', () => {
  it('offers the four tools over the released repositories of the reader', () => {
    const offer = context().offer();
    expect(offer.repositories).toEqual(['game']);
    expect(offer.specs.map((spec) => spec.name)).toEqual(['repo_list', 'repo_grep', 'repo_read', 'git_log']);
    expect(context(OWNED, true).offer().repositories).toEqual(['game', 'vault']);
  });

  it('takes the reader from the host, never from the plugin: a plugin can only narrow it', async () => {
    // The connection's flag is off: nothing a plugin passes opens a Private repository.
    expect(context(OWNED, false).offer({ model: 'local-model' }).repositories).toEqual(['game']);
    expect(context(OWNED, false).offer({ mayReadPrivate: true } as never).repositories).toEqual(['game']);
    expect((await context(OWNED, false).run({ name: 'repo_read', argsJson: '{"repo":"vault","path":"src/b.ts"}', mayReadPrivate: true } as never)).text).toMatch(/^Error: .*there is no repository "vault"/);
    // The flag is on: the turn's model counts as for ctx.llm.chat, and withoutPrivate narrows.
    expect(context(OWNED, true).offer({ model: 'glm-cloud' }).repositories).toEqual(['game']);
    expect(context(OWNED, true).offer({ withoutPrivate: true }).repositories).toEqual(['game']);
    expect((await context(OWNED, true).run({ name: 'repo_read', argsJson: '{"repo":"vault","path":"src/b.ts"}', withoutPrivate: true })).text).toMatch(/^Error: .*there is no repository "vault"/);
  });

  it('a harness turn is judged by its route\'s own flag, never the Assistant\'s connection (owner 2026-12-22)', async () => {
    const flagged = 'kimi/moonshot/kimi';
    // The Assistant's flag is off: the flagged route still reads Private.
    expect(context(OWNED, false).offer({ model: 'kimi', route: { served: flagged, flagged } }).repositories).toEqual(['game', 'vault']);
    expect((await context(OWNED, false).run({ name: 'repo_read', argsJson: '{"repo":"vault","path":"src/b.ts"}', model: 'kimi', route: { served: flagged, flagged } })).private).toBe(true);
    // The Assistant's flag is on: another route, no route known yet, or none flagged reads no Private repository.
    for (const route of [{ served: 'kimi/moonshot-2/kimi', flagged }, { served: null, flagged }, { served: flagged, flagged: null }]) {
      expect(context(OWNED, true).offer({ model: 'kimi', route }).repositories).toEqual(['game']);
      expect((await context(OWNED, true).run({ name: 'repo_read', argsJson: '{"repo":"vault","path":"src/b.ts"}', model: 'kimi', route })).text).toMatch(/^Error: .*there is no repository "vault"/);
    }
    // A -cloud model in the flagged route's key stays off, whatever model the turn names or omits; a turn that narrows itself too.
    const cloud = 'glm-cloud/moonshot/opencode';
    expect(context(OWNED, false).offer({ route: { served: cloud, flagged: cloud } }).repositories).toEqual(['game']);
    expect(context(OWNED, false).offer({ model: 'kimi', route: { served: cloud, flagged: cloud } }).repositories).toEqual(['game']);
    expect(context(OWNED, false).offer({ model: 'kimi', route: { served: flagged, flagged }, withoutPrivate: true }).repositories).toEqual(['game']);
  });

  it('honours the route claim only from the tickets plugin: another plugin\'s matching route widens nothing', async () => {
    const flagged = 'kimi/moonshot/kimi';
    expect(context(OWNED, false, 'other').offer({ model: 'kimi', route: { served: flagged, flagged } }).repositories).toEqual(['game']);
    expect((await context(OWNED, false, 'other').run({ name: 'repo_read', argsJson: '{"repo":"vault","path":"src/b.ts"}', route: { served: flagged, flagged } })).text).toMatch(/^Error: .*there is no repository "vault"/);
    // For another plugin the host's own reader stands: the Assistant's flag with the turn's model.
    expect(context(OWNED, true, 'other').offer({ model: 'kimi', route: { served: 'x/y/z', flagged } }).repositories).toEqual(['game', 'vault']);
  });

  it('offers nothing while every repository is closed (Deny, or lists that cannot be read), and nothing without the tools', () => {
    expect(context({ default: 'none' }, true).offer()).toEqual({ repositories: [], specs: [] });
    expect(context({ default: 'local' }, false).offer()).toEqual({ repositories: [], specs: [] });
    expect(releasedRepoTools(undefined, () => true, 'tickets').offer()).toEqual({ repositories: [], specs: [] });
  });

  it('reads a file of a released repository as an untrusted block, and refuses a path on the deny list', async () => {
    expect((await read('src/a.ts')).text).toContain('export const a = 1;');
    expect((await read('src/a.ts')).text).toMatch(/^<untrusted source="repo"/);
    expect((await read('.env')).text).toMatch(/^Error: .env is not read: it may hold secrets/);
    expect((await read('ops/deploy.sh')).text).toMatch(/^Error: /);
    expect((await read('ops/deploy.sh')).text).not.toContain('rm -rf');
  });

  it('does not read a repository that is not released to the reader, whatever the workspace holds', async () => {
    expect((await read('src/b.ts', 'vault', false)).text).toMatch(/^Error: .*there is no repository "vault"/);
    expect((await read('src/c.ts', 'legacy', true)).text).toMatch(/^Error: .*there is no repository "legacy"/);
    expect((await context({ default: 'none' }, true).run({ name: 'repo_read', argsJson: '{"path":"src/a.ts"}' })).text).toMatch(/^Error:/);
    expect((await releasedRepoTools(undefined, () => true, 'tickets').run({ name: 'repo_read', argsJson: '{"path":"src/a.ts"}' })).text).toMatch(/^Error:/);
  });

  it('tells the caller when a call was let through on a repository that holds a Private folder', async () => {
    expect((await read('src/b.ts', 'vault', true)).private).toBe(true);
    expect((await read('src/a.ts', 'game', true)).private).toBeUndefined();
  });
});
