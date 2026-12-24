/**
 * Where a repository tool may look (req-611): a repository named by the call, and a path inside it.
 * A path is repository-relative, never absolute, never `..`; the deny list (`deny.ts`) is asked by
 * path first, and a file is read only when its resolved path — every link followed — still lies
 * inside the repository's resolved root. Each refusal is a sentence the model can act on (ADR-0071).
 */
import { deniedReason } from './deny';
import { repoRefusal } from './repo-gate';
import type { DenyList } from '../../packages/workspace/src/deny/deny-list';
import type { RepoHost, RepoRef } from './types';

/** A refusal: the model reads `Error: …` and corrects the call. */
export class RepoRefusal extends Error {}

/** The repository a call names; the only one when it names none. */
export function repoOf(repos: readonly RepoRef[], name: unknown): RepoRef {
  if (typeof name === 'string' && name.trim() !== '') {
    const found = repos.find((repo) => repo.name === name.trim()) ?? repos.find((repo) => repo.name.toLowerCase() === name.trim().toLowerCase());
    if (found === undefined) {
      throw new RepoRefusal(`there is no repository "${name}" in this workspace — it has ${repos.map((repo) => `"${repo.name}"`).join(', ')}.`);
    }
    return found;
  }
  if (repos.length === 1) {
    return repos[0]!;
  }
  throw new RepoRefusal(`name the repository: ${repos.map((repo) => `"${repo.name}"`).join(', ')}.`);
}

/** A repository-relative path in its plain form ('' = the root); refuses an absolute path or `..`. */
export function relativePathOf(value: unknown): string {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value !== 'string') {
    throw new RepoRefusal('`path` must be text.');
  }
  const path = value.trim().replace(/\\/g, '/');
  if (/^([a-zA-Z]:|\/|~)/.test(path)) {
    throw new RepoRefusal(`"${value}" is not relative to the repository root — give the path from the root, e.g. "src/app".`);
  }
  const parts = path.split('/').filter((part) => part !== '' && part !== '.');
  if (parts.includes('..')) {
    throw new RepoRefusal(`"${value}" leaves the repository — paths stay inside it.`);
  }
  return parts.join('/');
}

/** Refuses a path on the deny list. */
export function assertReadable(path: string, deny?: DenyList): void {
  const reason = path === '' ? null : deniedReason(path, deny);
  if (reason !== null) {
    throw new RepoRefusal(`${path} is not read: ${reason}.`);
  }
}

const slashes = (path: string): string => path.replace(/\\/g, '/').replace(/\/+$/, '');

/** Case-insensitive on a drive-letter path (Windows), exact elsewhere. */
function inside(root: string, path: string): boolean {
  const fold = /^[a-zA-Z]:/.test(root) ? (s: string): string => s.toLowerCase() : (s: string): string => s;
  return fold(path) === fold(root) || fold(path).startsWith(`${fold(root)}/`);
}

/**
 * Where `path` really lies, every link followed, relative to the repository; null: outside it; undefined: it
 * is not there. git's own listing and search walk a folder link too, so what they name is judged by both places.
 */
export async function realPlace(host: RepoHost, repo: RepoRef, path: string): Promise<string | null | undefined> {
  const real = await host.realpath(`${slashes(repo.root)}/${path}`).catch(() => null);
  const root = slashes(await host.realpath(repo.root).catch(() => repo.root));
  if (real === null) {
    return undefined;
  }
  return inside(root, slashes(real)) ? slashes(real).slice(root.length + 1) : null;
}

/** The absolute file a read may open: on no deny list, and inside the repository once links are followed. */
export async function resolvedFile(host: RepoHost, repo: RepoRef, path: string): Promise<string> {
  assertReadable(path, repo.deny);
  if (path === '') {
    throw new RepoRefusal('`path` names a file, not the repository itself.');
  }
  // req-817: the gate of Pia's access — on the path as named first (whether it exists is no answer of the gate's) …
  const named = repoRefusal(repo, path);
  if (named !== null) {
    throw new RepoRefusal(named);
  }
  const absolute = `${slashes(repo.root)}/${path}`;
  const real = await host.realpath(absolute).catch(() => null);
  if (real === null) {
    throw new RepoRefusal(`${path} does not exist in ${repo.name} — list the folder with repo_list or search with repo_grep.`);
  }
  const root = await host.realpath(repo.root).catch(() => slashes(repo.root));
  if (!inside(slashes(root), slashes(real))) {
    throw new RepoRefusal(`${path} is not read: it points outside the repository.`);
  }
  const relReal = slashes(real).slice(slashes(root).length + 1);
  assertReadable(relReal, repo.deny);
  // … then on where it really lies, so a link cannot lead into a folder she may not read.
  const gated = repoRefusal(repo, relReal);
  if (gated !== null) {
    throw new RepoRefusal(gated);
  }
  return slashes(real);
}
