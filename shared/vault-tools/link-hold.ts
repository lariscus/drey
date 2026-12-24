/**
 * L5 of milestone 937, made cheap in review round 3 (M-c): which files a listing holds back for
 * where they really lie. A realpath per file cost a listing of 5000 files 1.3 s; here an entry the listing marks as a
 * link (a symlink, a junction) is resolved itself, and every other file is placed by its folder — each distinct folder
 * resolved once, in one batch (`ToolVault.realPaths`: the vault's root once). A folder's real path carries every link
 * above it, so a junction anywhere on the way is followed.
 */
import type { ToolVault } from './types';

/** One file of a listing and whether the listing marks it as a link. */
export interface ListedFile {
  readonly path: string;
  readonly link: boolean;
}

/** Judges a file by its real place: true = held back (`ToolScope.linkJudge`). */
export type LinkJudge = (path: string, real: string | null) => boolean;

function parentOf(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash === -1 ? '' : path.slice(0, slash);
}

/** Every path resolved: in one batch where the vault offers it, else one by one; one that fails stands as itself. */
async function resolveAll(vault: ToolVault, paths: readonly string[], vaultId: string): Promise<ReadonlyMap<string, string | null>> {
  if (paths.length === 0) {
    return new Map();
  }
  const reals =
    vault.realPaths !== undefined
      ? await vault.realPaths(paths, vaultId)
      : await Promise.all(paths.map((path) => vault.realPath(path, vaultId).catch(() => path)));
  return new Map(paths.map((path, index) => [path, reals[index] === undefined ? path : reals[index]]));
}

/** Where `file` really lies: itself for a link, else its folder's real path and its name; null = out of the vault. */
function placeOf(file: ListedFile, reals: ReadonlyMap<string, string | null>): string | null {
  if (file.link) {
    const at = reals.get(file.path);
    return at === undefined ? file.path : at;
  }
  const folder = parentOf(file.path);
  if (folder === '') {
    return file.path;
  }
  const at = reals.get(folder);
  const real = at === undefined ? folder : at;
  return real === null ? null : `${real === '' ? '' : `${real}/`}${file.path.slice(folder.length + 1)}`;
}

/** The files of `files` the listing holds back; none where `judge` is null (no right gates the vault). */
export async function heldByLinks(vault: ToolVault, vaultId: string, files: readonly ListedFile[], judge: LinkJudge | null): Promise<ReadonlySet<string>> {
  if (judge === null || files.length === 0) {
    return new Set();
  }
  const folders = new Set(files.filter((file) => !file.link).map((file) => parentOf(file.path)).filter((folder) => folder !== ''));
  const reals = await resolveAll(vault, [...folders, ...files.filter((file) => file.link).map((file) => file.path)], vaultId);
  const held = new Set<string>();
  for (const file of files) {
    const real = placeOf(file, reals);
    if ((real === null || real.toLowerCase() !== file.path.toLowerCase()) && judge(file.path, real)) {
      held.add(file.path);
    }
  }
  return held;
}
