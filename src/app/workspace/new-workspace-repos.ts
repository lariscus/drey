import type { NewWorkspaceRequest } from '../../../shared/ipc-api';
import { isGitUrl, repositoryNameOf } from '../../../shared/workspace-location';

/**
 * The *Folders* list of New workspace… (req-644b, req-703): pure, so the dialog only holds
 * signals and the rules live here. A row is one folder: cloned from a URL into a folder inside
 * the workspace folder, or a folder on this device linked where it is — with its *Read only*
 * switch. Whether it is a Git repository is seen on disk, never chosen.
 */
export type RepoKind = 'clone' | 'folder';

export interface RepoRow {
  readonly id: number;
  readonly kind: RepoKind;
  /** clone: the URL as typed. */
  readonly url: string;
  /** clone: the folder's name inside the workspace folder. */
  readonly folder: string;
  /** clone: the folder was typed, so it no longer follows the URL. */
  readonly folderEdited: boolean;
  /** folder: the folder on this device. */
  readonly path: string;
  /** folder: the *Read only* switch (req-703). */
  readonly readOnly: boolean;
  /** clone: still the URL field (not resolved into a row yet). */
  readonly open: boolean;
  /** clone: `git ls-remote`'s refusal at Create. */
  readonly remoteError: string | null;
  /** clone, folder: the Branch field (req-645); '' = the remote's default (clone) or the repository's current branch (folder). Shown only where git knows branches. */
  readonly branch: string;
}

/** What the line under a URL says: nothing, where it is cloned, or that it is no Git URL. */
export type UrlState = 'none' | 'ok' | 'bad';

const POSIX = typeof navigator !== 'undefined' && !/win/i.test(navigator.platform);

export function urlStateOf(url: string): UrlState {
  return url.trim() === '' ? 'none' : isGitUrl(url, POSIX) ? 'ok' : 'bad';
}

/** The repository's name a URL names, as it is: `…/nutty-express.git` → `nutty-express` (req-644b). */
export function nameFromUrl(url: string): string {
  return url.trim() === '' ? '' : repositoryNameOf(url);
}

/** A URL as a row shows it: without its scheme (`github.com/owner/nutty-express.git`). */
export function shortUrl(url: string): string {
  return url.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
}

export function baseNameOf(folder: string): string {
  return folder.split(/[\\/]/).filter((p) => p !== '').pop() ?? folder;
}

/** The folder a path sits in: `D:\code\engine-tools` → `D:\code`. */
export function parentOf(folder: string): string {
  const trimmed = folder.replace(/[\\/]+$/, '');
  const at = Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/'));
  return at <= 0 ? trimmed : trimmed.slice(0, at);
}

/** `child` under `parent`'s last name, in `location`'s separator: `nutty-express\nutty-express`. */
export function insideName(location: string, child: string): string {
  const sep = location.includes('/') && !location.includes('\\') ? '/' : '\\';
  return `${baseNameOf(location)}${sep}${child}`;
}

let nextId = 1;

export function newRow(kind: RepoKind, fields: Partial<Omit<RepoRow, 'id' | 'kind'>> = {}): RepoRow {
  return { id: nextId++, kind, url: '', folder: '', folderEdited: false, path: '', readOnly: false, open: false, remoteError: null, branch: '', ...fields };
}

/** The URL of a clone row changed: its folder follows the repository's name until it was typed. */
export function withUrl(row: RepoRow, url: string): RepoRow {
  return { ...row, url, remoteError: null, branch: '', folder: row.folderEdited ? row.folder : nameFromUrl(url) };
}

/** Rows that may carry a Branch field (req-645): a clone (its remote's branches) and a writable folder (its own, when it is a Git repository). */
export function hasBranchField(row: RepoRow): boolean {
  return (row.kind === 'clone' && !row.open) || (row.kind === 'folder' && !row.readOnly);
}

/** Where a row's branches are read: the clone's URL, the linked repository's folder. */
export function branchSourceOf(row: RepoRow): string {
  return (row.kind === 'clone' ? row.url : row.path).trim();
}

/** The name a row shows: its folder (clone) or the folder's own name (folder). */
export function rowName(row: RepoRow): string {
  return row.kind === 'folder' ? baseNameOf(row.path) : row.folder.trim();
}

/** A row that counts: an open clone field only once its URL is a Git URL. */
export function isListed(row: RepoRow): boolean {
  if (row.kind !== 'clone') {
    return true;
  }
  return urlStateOf(row.url) === 'ok';
}

/** Folders inside the workspace folder that two rows both want (case-insensitive, as Windows). */
export function takenFolders(rows: readonly RepoRow[]): ReadonlySet<string> {
  const seen = new Set<string>();
  const taken = new Set<string>();
  for (const row of rows) {
    if (row.kind === 'clone' && isListed(row)) {
      const key = row.folder.trim().toLowerCase();
      if (key !== '') {
        if (seen.has(key)) {
          taken.add(key);
        }
        seen.add(key);
      }
    }
  }
  return taken;
}

/** True when every row can be made: valid URLs, a folder for each, none wanted twice. */
export function rowsValid(rows: readonly RepoRow[]): boolean {
  const taken = takenFolders(rows);
  return rows.every((row) => {
    if (row.kind === 'clone') {
      return urlStateOf(row.url) !== 'bad' && (urlStateOf(row.url) === 'none' || (row.folder.trim() !== '' && !taken.has(row.folder.trim().toLowerCase())));
    }
    return true;
  });
}

/** The request's folder fields for these rows. */
export function requestOf(rows: readonly RepoRow[]): Pick<NewWorkspaceRequest, 'clones' | 'folders' | 'folderBranches' | 'readOnlyFolders'> {
  const clones = rows
    .filter((r) => r.kind === 'clone' && isListed(r))
    .map((r) => ({ url: r.url.trim(), folder: r.folder.trim(), ...(r.branch.trim() === '' ? {} : { branch: r.branch.trim() }) }));
  const branches = rows.filter((r) => r.kind === 'folder' && !r.readOnly && r.branch.trim() !== '').map((r) => [r.path, r.branch.trim()] as const);
  return {
    ...(clones.length > 0 ? { clones } : {}),
    ...(branches.length > 0 ? { folderBranches: Object.fromEntries(branches) } : {}),
    folders: rows.filter((r) => r.kind === 'folder' && !r.readOnly).map((r) => r.path),
    readOnlyFolders: rows.filter((r) => r.kind === 'folder' && r.readOnly).map((r) => r.path),
  };
}
