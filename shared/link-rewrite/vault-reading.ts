import type { VaultFileEntry } from '../ipc-api';
import type { NoteStamp } from '../plugin-api';

/** How a rename reads the notes of a vault (`rewriter.ts`). */

/**
 * A note as a preview read it, with the modification time its read
 * reported (taken before the text, so the time is never newer than it)
 * and its size in bytes.
 */
export interface HeldNote {
  readonly content: string;
  readonly crlf: boolean;
  readonly mtimeMs: number | undefined;
  readonly size: number;
}

interface NoteReader {
  readFile(relativePath: string, vaultId?: string): Promise<{ content: string; modifiedMs?: number }>;
  listMarkdownStats?(vaultId?: string): Promise<ReadonlyArray<{ path: string; mtimeMs: number; size: number }>>;
}

const utf8 = new TextEncoder();

/** The note with `\n` line ends; null when it cannot be read. */
export async function readNote(vault: NoteReader, note: string, vaultId: string | undefined): Promise<HeldNote | null> {
  try {
    const { content, modifiedMs } = await vault.readFile(note, vaultId);
    return {
      content: content.replace(/\r\n/g, '\n'),
      crlf: content.includes('\r\n'),
      mtimeMs: modifiedMs,
      size: utf8.encode(content).length,
    };
  } catch {
    return null;
  }
}

export async function stampsOf(vault: NoteReader, vaultId: string | undefined): Promise<ReadonlyMap<string, NoteStamp>> {
  const stats = (await vault.listMarkdownStats?.(vaultId)) ?? [];
  return new Map(stats.map(({ path, mtimeMs, size }) => [path, { mtimeMs, size }]));
}

/** A preview's note, when its modification time and its size still match the vault's. */
export function reusable(prior: HeldNote | undefined, stamp: NoteStamp | undefined): HeldNote | null {
  return prior !== undefined && stamp !== undefined && prior.mtimeMs === stamp.mtimeMs && prior.size === stamp.size
    ? prior
    : null;
}

export function flattenFiles(entries: readonly VaultFileEntry[], out: string[] = []): string[] {
  for (const entry of entries) {
    if (entry.type === 'directory') {
      flattenFiles(entry.children ?? [], out);
    } else {
      out.push(entry.relativePath);
    }
  }
  return out;
}

/** The files of a tree that git ignores, by their own name or a folder above them. */
export function ignoredFiles(entries: readonly VaultFileEntry[]): ReadonlySet<string> {
  return new Set(entries.flatMap((entry) => (entry.ignored === true ? flattenFiles([entry]) : [...ignoredFiles(entry.children ?? [])])));
}

/** The folders of a tree that could not be read: what links there are in them is not known. */
export function unreadFolders(entries: readonly VaultFileEntry[]): string[] {
  return entries.flatMap((entry) => (entry.unreadable === true ? [entry.relativePath] : unreadFolders(entry.children ?? [])));
}

/** The path of every file and folder of a tree, an empty folder too. */
const pathsOf = (entries: readonly VaultFileEntry[]): string[] => entries.flatMap((entry) => [entry.relativePath, ...pathsOf(entry.children ?? [])]);

/**
 * The path of a file or folder as the vault spells it; `typed` itself when the vault has neither. A disk that tells
 * cases apart may hold `work` beside `Work`: the one named exactly is meant, also when it is empty.
 */
export function spelledAs(tree: readonly VaultFileEntry[], typed: string): string {
  const paths = pathsOf(tree);
  if (paths.includes(typed)) {
    return typed;
  }
  const key = typed.toLowerCase();
  return paths.find((path) => path.toLowerCase() === key) ?? typed;
}
