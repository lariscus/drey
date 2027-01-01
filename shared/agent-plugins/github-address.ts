/** What he typed into *Add from GitHub*, read into a repository, a folder and a tag or branch. Pure. */

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO = /^(?!\.+$)[A-Za-z0-9._-]{1,100}$/;
const REF = /^(?!.*(?:\.\.|\.lock$))[A-Za-z0-9][A-Za-z0-9._-]*$/;

export interface GithubPlace {
  readonly owner: string;
  readonly repo: string;
  /** The folder in the repository, `/`-separated; '' is its root. */
  readonly path: string;
}

/**
 * `github.com/o/r`, the same as `https://` or `git@` address, `o/r`, and the address of a folder or a file as the
 * browser shows it, `…/tree/<tag or branch>/<folder>`. Null: none of them. A branch with a slash in its name cannot be
 * told from a folder there, so its first part counts.
 */
export function parseGithubAddress(typed: string): (GithubPlace & { readonly ref?: string }) | null {
  const [owner = '', name = '', view, ref, ...below] = partsOf(typed);
  const repo = name.replace(/\.git$/i, '');
  if (!OWNER.test(owner) || !REPO.test(repo)) {
    return null;
  }
  if (view === undefined) {
    return { owner, repo, path: '' };
  }
  const folder = /^skill\.md$/i.test(below.at(-1) ?? '') ? below.slice(0, -1) : below;
  const fits = ['tree', 'blob'].includes(view) && ref !== undefined && REF.test(ref) && folder.every((part) => part !== '' && !/^\.+$/.test(part) && !/[\\\u0000]/.test(part));
  return fits ? { owner, repo, path: folder.join('/'), ref } : null;
}

function partsOf(typed: string): readonly string[] {
  const address = typed
    .trim()
    .replace(/[?#].*$/, '')
    .replace(/^git@github\.com:/i, '')
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '')
    .replace(/\/+$/, '');
  try {
    return address.split('/').map(decodeURIComponent);
  } catch {
    return [];
  }
}

/** As a person reads it: `github.com/acme/skills`. */
export const addressOf = ({ owner, repo, path }: GithubPlace): string => ['github.com', owner, repo, ...(path === '' ? [] : [path])].join('/');

export const titleOf = (place: GithubPlace): string => addressOf(place).slice('github.com/'.length);

/** The one name of a place among the packages; GitHub takes an owner and a repository in any letter case. No folder on a disk is named so: those have a full path. */
export const githubPlace = (place: GithubPlace): string => addressOf({ ...place, owner: place.owner.toLowerCase(), repo: place.repo.toLowerCase() });
