/**
 * The read point for the repository tools: a repository is a source of the workspace, and its folders take the
 * source's rule from the same decision the vault tools ask (`decideAccess`) — no second gate of their own. A
 * repository without a right is not gated.
 */
import { accessRefusal, decideAccess, isClosed, gatedLines, gatedPlace, gateFolder, type AccessDecision, type VaultAccess } from '../vault-tools';
import type { RepoRef } from './types';

/** The repository's right as the shared decision reads it: one "vault", keyed by the repository's name. */
function accessOf(repo: RepoRef): VaultAccess | undefined {
  return repo.access === undefined ? undefined : { vaults: { [repo.name]: repo.access } };
}

/** The decision for `path` (repository-relative, '' = the root); null = not gated. */
export function repoDecision(repo: RepoRef, path: string): AccessDecision | null {
  return decideAccess(accessOf(repo), repo.name, path);
}

/** Whether a listing or a search may show `path`. */
export function isRepoReleased(repo: RepoRef, path: string): boolean {
  const decision = repoDecision(repo, path);
  return decision === null || decision === 'open';
}

/** Whether the right closes anything of the repository at all. */
export function holdsClosed(repo: RepoRef): boolean {
  const pia = repo.access?.pia;
  return pia !== undefined && [pia.default, ...Object.values(pia.sources ?? {}), ...Object.values(pia.folders ?? {})].some((state) => state === 'none' || state === 'local');
}

/** The refusal of reading `path` — a file, or a folder with `folder` — without its `Error: ` (the runner adds it); null when the gate lets it through. */
export function repoRefusal(repo: RepoRef, path: string, folder = false): string | null {
  const decision = repoDecision(repo, path);
  if (decision === null || decision === 'open') {
    return null;
  }
  const named = gateFolder(accessOf(repo), repo.name, folder ? `${path}/x` : path);
  const place = path === '' ? `the repository "${repo.name}"` : gatedPlace(repo.name, named);
  return accessRefusal(decision, place)?.replace(/^Error: /, '') ?? null;
}

/** The lines a listing or a search ends with for the paths the gate held back: each folder once, never a file. */
export function repoGatedLines(repo: RepoRef, paths: readonly string[]): string[] {
  const closed = new Set<string>();
  for (const path of paths) {
    if (isClosed(repoDecision(repo, path))) {
      const folder = gateFolder(accessOf(repo), repo.name, path);
      closed.add(folder === '' ? '(files at the top level)' : `${folder}/`);
    }
  }
  return gatedLines([...closed].sort((a, b) => a.localeCompare(b)));
}
