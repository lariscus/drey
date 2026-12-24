/**
 * Where a new workspace lives (req-535, ADR-0116): the default Location, the
 * folder a Git URL is cloned into, and the shape of a Git URL. Pure, so the New workspace
 * dialog and the main process agree on every path they show and make.
 */

/** A workspace name as a folder name: characters Windows refuses become spaces, trimmed. */
export function workspaceFolderName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim();
  return clean === '' ? 'Workspace' : clean;
}

/** `parent` joined with `child`, in the separator `parent` already uses (`\` on Windows paths). */
export function joinFolder(parent: string, child: string): string {
  const sep = parent.includes('\\') || !parent.includes('/') ? '\\' : '/';
  const base = parent.replace(/[\\/]+$/, '');
  return base === '' ? child : `${base}${sep}${child}`;
}

/** The Location a workspace of this name gets under `parent` (*New workspaces in*, or a chosen folder). */
export function locationFor(parent: string, name: string): string {
  return joinFolder(parent, workspaceFolderName(name));
}

/** The repository's own name in a URL: `…/lariscus.git` → `lariscus`. */
export function repositoryNameOf(url: string): string {
  const last =
    url
      .trim()
      .replace(/[\\/]+$/, '')
      .split(/[\\/:]/)
      .pop() ?? '';
  return last.replace(/\.git$/i, '') || 'repository';
}

/**
 * The folder a repository of the workspace is cloned into. The one place that decides it:
 * a subfolder of the main folder named after the repository (req-508b; owner decision "B" of
 * 2026-11-24, req-535: a clone is never the main folder itself).
 */
export function cloneFolderOf(location: string, repositoryName: string): string {
  return joinFolder(location, repositoryName);
}

/**
 * True when `url` has the shape git clones from: `https://`, `http://`, `ssh://`, `git://`,
 * `file://`, scp-like `user@host:path`, or a local or UNC path. Shape only; whether the
 * repository exists is `git ls-remote`'s answer. `posix`: a local path is `/…` (Linux, macOS), on Windows it is not.
 */
export function isGitUrl(url: string, posix = false): boolean {
  const value = url.trim();
  if (value === '' || /\s/.test(value)) {
    return false;
  }
  return (
    /^(https?|ssh|git):\/\/[^/]+\/\S+$/i.test(value) ||
    /^file:\/\/\S+$/i.test(value) ||
    /^[\w.-]+@[\w.-]+:[^\\/].*$/.test(value) ||
    (posix && /^\/[^/]/.test(value)) ||
    /^[a-z]:[\\/]/i.test(value) ||
    /^\\\\[^\\]+\\[^\\]+/.test(value)
  );
}
