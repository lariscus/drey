/** The walks behind `VaultManager`'s listings: a vault's notes, flat, and its tree. */
import type { Dirent } from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { GitIgnoredPaths } from '../packages/workspace/src/git-ignore/git-ignored-paths';
import type { VaultFileEntry } from '../shared/ipc-api';
import type { NoteListingGaps } from '../shared/plugin-api';
import { commentedPathOf, isReviewSidecar } from '../shared/review';
import { isStagedName } from './staged-moves';
import { VaultScanRules } from './vault-scan-rules';

/** Which part of which vault a walk covers. */
export interface VaultWalk {
  /** The vault's folder. */
  readonly root: string;
  /** The folder the walk begins in, when it is not the root. */
  readonly start?: string;
  /** The folders of other shown vaults inside it: not this vault's. */
  readonly others: readonly string[];
}

export interface NoteListing {
  /** Vault-relative, forward slashes, sorted. */
  readonly paths: string[];
  /** Folders below the start that are there and could not be read. */
  readonly unread: string[];
}

/** The notes an index and a search cover, and what was left out of them. */
export interface SearchableNotes extends NoteListing, NoteListingGaps {
  readonly paths: string[];
  readonly unread: string[];
}

const codeOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | null)?.code;

export const isGone = (error: unknown): boolean => codeOf(error) === 'ENOENT' || codeOf(error) === 'ENOTDIR';

/** Reads folders for one walk and keeps what it could not read. The folder the walk begins in must be readable. */
class FolderReader {
  readonly unread: string[] = [];
  private lost = false;
  private readonly rules: VaultScanRules;

  constructor(private readonly walk: VaultWalk) {
    this.rules = new VaultScanRules(walk.root, walk.others);
  }

  relative(fullPath: string): string {
    return path.relative(this.walk.root, fullPath).split(path.sep).join('/');
  }

  /** What `dir` shows of itself, by the vault's scan rules. */
  async read(dir: string): Promise<{ readonly all: readonly Dirent[]; readonly shown: readonly Dirent[] } | null> {
    try {
      const all = await fsp.readdir(dir, { withFileTypes: true });
      const atRoot = this.relative(dir) === '';
      const shown = all.filter(({ name }) => !this.rules.hidesEntry({ name, atRoot, fullPath: path.join(dir, name) }));
      return { all, shown };
    } catch (error) {
      if (dir === (this.walk.start ?? this.walk.root)) {
        throw error;
      }
      if (isGone(error)) {
        this.lost = true;
      } else {
        this.unread.push(this.relative(dir));
      }
      return null;
    }
  }

  /** A folder went away during the walk: with it the whole vault may have, and then this is no listing of it. */
  async finish(): Promise<void> {
    if (this.lost) {
      await fsp.stat(this.walk.root);
    }
  }
}

const namesOf = (dirents: readonly Dirent[]): string[] => dirents.map(({ name }) => name);

async function collectNotes(walk: VaultWalk, ignored: GitIgnoredPaths | null): Promise<NoteListing & { readonly leftOut: boolean; readonly folders: string[] }> {
  const reader = new FolderReader(walk);
  const paths: string[] = [];
  const folders: string[] = [];
  let leftOut = false;
  const visit = async (dir: string): Promise<void> => {
    const entries = await reader.read(dir);
    if (entries === null) {
      return;
    }
    await ignored?.enter(reader.relative(dir), namesOf(entries.all));
    for (const dirent of entries.shown) {
      const fullPath = path.join(dir, dirent.name);
      const isFolder = dirent.isDirectory();
      if (!isFolder && !(dirent.isFile() && dirent.name.toLowerCase().endsWith('.md'))) {
        continue;
      }
      if (ignored?.ignores(reader.relative(fullPath), isFolder) === true) {
        leftOut = true;
      } else if (isFolder) {
        folders.push(reader.relative(fullPath));
        await visit(fullPath);
      } else {
        paths.push(reader.relative(fullPath));
      }
    }
  };
  await visit(walk.start ?? walk.root);
  await reader.finish();
  paths.sort((a, b) => a.localeCompare(b));
  return { paths, unread: reader.unread, leftOut, folders };
}

/** Every `.md` file the walk covers, whatever git ignores. */
export function listNotes(walk: VaultWalk): Promise<NoteListing> {
  return collectNotes(walk, null);
}

/** What a watcher has to know of a vault before it can tell what changed. Paths relative to the root. */
export interface WatchedContent {
  readonly notes: readonly string[];
  readonly folders: readonly string[];
  /** Whether a path lies in a folder git ignores, as this walk saw the ignore files. */
  readonly isIgnored: (rel: string) => boolean;
}

export async function watchedContentOf(walk: VaultWalk): Promise<WatchedContent> {
  const ignored = await GitIgnoredPaths.of(walk.root);
  const { paths: notes, folders } = await collectNotes(walk, ignored);
  const known = new Map<string, boolean>([['', false]]);
  const isIgnored = (folder: string): boolean => {
    const before = known.get(folder);
    if (before !== undefined) {
      return before;
    }
    const found = isIgnored(folder.slice(0, Math.max(0, folder.lastIndexOf('/')))) || ignored.ignores(folder, true);
    known.set(folder, found);
    return found;
  };
  return { notes, folders, isIgnored: (rel) => isIgnored(rel.slice(0, Math.max(0, rel.lastIndexOf('/')))) };
}

/** The `.md` files of a vault without those git ignores (ADR-0116). */
export async function listSearchableNotes(walk: VaultWalk): Promise<SearchableNotes> {
  const ignored = await GitIgnoredPaths.of(walk.root);
  const { paths, unread, leftOut } = await collectNotes(walk, ignored);
  return { paths, unread, ignoresSome: leftOut, isIgnored: (rel) => ignored.isIgnored(rel) };
}

const byKindAndName = (a: VaultFileEntry, b: VaultFileEntry): number =>
  a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'directory' ? -1 : 1;

/**
 * The vault's tree. What git ignores is in it and says so, a folder that cannot be read too. `left` gets what a
 * broken-off move left behind.
 */
export async function readTree(walk: VaultWalk, left: string[]): Promise<VaultFileEntry[]> {
  const reader = new FolderReader(walk);
  const ignored = await GitIgnoredPaths.of(walk.root);
  const visit = async (dir: string, insideIgnored: boolean): Promise<VaultFileEntry[] | null> => {
    const entries = await reader.read(dir);
    if (entries === null) {
      return null;
    }
    left.push(...namesOf(entries.all).filter(isStagedName).map((name) => path.join(dir, name)));
    if (!insideIgnored) {
      await ignored.enter(reader.relative(dir), namesOf(entries.all));
    }
    const names = new Set(namesOf(entries.all).map((name) => name.toLowerCase()));
    // A file's comments (ADR-0113) travel with it and stay out of sight; those whose file is gone are shown, to be found.
    const staysHidden = (name: string): boolean => isReviewSidecar(name) && names.has(commentedPathOf(name).toLowerCase());
    const out: VaultFileEntry[] = [];
    for (const dirent of entries.shown) {
      const { name } = dirent;
      const isFolder = dirent.isDirectory();
      if (!isFolder && (!dirent.isFile() || staysHidden(name))) {
        continue;
      }
      const fullPath = path.join(dir, name);
      const relativePath = reader.relative(fullPath);
      const mark = !insideIgnored && ignored.ignores(relativePath, isFolder) ? { ignored: true as const } : {};
      if (!isFolder) {
        out.push({ name, relativePath, type: 'file', ...mark });
        continue;
      }
      const children = await visit(fullPath, insideIgnored || 'ignored' in mark);
      out.push({ name, relativePath, type: 'directory', children: children ?? [], ...mark, ...(children === null ? { unreadable: true as const } : {}) });
    }
    return out.sort(byKindAndName);
  };
  const tree = (await visit(walk.start ?? walk.root, false)) ?? [];
  await reader.finish();
  return tree;
}
