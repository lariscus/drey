/**
 * The file bookkeeping under the note history's root (ADR-0060): the per-vault
 * index, a note's version list and the pruning of both. Pure helpers over a
 * folder; `NoteHistoryStore` sequences them.
 */
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import type { NoteHistoryEntry } from '../../../../shared/ipc/notes';
import { readStoredList, setListAside } from './stored-list';

/** `vault.history` as the store reads it at every call (config is live). */
export interface NoteHistoryLimits {
  readonly enabled: boolean;
  readonly keepDays: number;
  readonly maxPerFile: number;
}

/** Vault-relative note path -> the random folder id that holds its versions. */
export type VaultIndex = Record<string, string>;

/** Replaces a file atomically: the host's own atomic write (Drey's `safe-file`, the engine's `atomicReplace`). */
export type ReplaceFile = (file: string, text: string) => Promise<void>;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The index key for `relPath`, matched case-insensitively (Windows paths). */
export function findKey(index: VaultIndex, relPath: string): string | null {
  if (Object.prototype.hasOwnProperty.call(index, relPath)) {
    return relPath;
  }
  const lower = relPath.toLowerCase();
  return Object.keys(index).find((key) => key.toLowerCase() === lower) ?? null;
}

/** Whether the caller writes the list afterwards (under the vault's lock): then a damaged file is set aside first. */
export interface ReadForWriting {
  readonly forWriting?: boolean;
}

const INDEX = 'index.json';
/** The index as it was last written, for a vault whose index is damaged: only it says which note a folder belongs to. */
const LAST_INDEX = 'index.last.json';

const isIndex = (value: unknown): value is VaultIndex => value !== null && typeof value === 'object' && !Array.isArray(value);
const isEntries = (value: unknown): value is NoteHistoryEntry[] => Array.isArray(value);

/** The index of the vault folder `dir`; rejects when it is there and cannot be read. */
export async function readIndexFile(dir: string, { forWriting }: ReadForWriting = {}): Promise<VaultIndex> {
  const file = path.join(dir, INDEX);
  const index = await readStoredList(file, isIndex);
  if (index.kind === 'ok') {
    return index.value;
  }
  const last = await readStoredList(path.join(dir, LAST_INDEX), isIndex);
  if (index.kind === 'damaged' && forWriting === true) {
    await setListAside(file);
  }
  return last.kind === 'ok' ? last.value : {};
}

export async function writeIndexFile(dir: string, index: VaultIndex, replace: ReplaceFile): Promise<void> {
  const text = JSON.stringify(index);
  await fsp.mkdir(dir, { recursive: true });
  await replace(path.join(dir, INDEX), text);
  // The second one only helps when the first is damaged: failing to write it fails nothing.
  await replace(path.join(dir, LAST_INDEX), text).catch(() => undefined);
}

/** Whether the vault folder `dir` has its second index: a history from before it gets one at the start. */
export function hasLastIndex(dir: string): Promise<boolean> {
  return fsp.access(path.join(dir, LAST_INDEX)).then(() => true, () => false);
}

/** `<time in base 36>-<6 hex>.md`: a version's file names its own time. */
const VERSION_FILE = /^([0-9a-z]+)-[0-9a-f]{6}\.md$/;

/** The versions that lie in `dir`, oldest first, for a note whose list is gone; who replaced them is not known. */
async function versionsFound(dir: string): Promise<NoteHistoryEntry[]> {
  const found: NoteHistoryEntry[] = [];
  for (const name of await fsp.readdir(dir).catch(() => [])) {
    const at = parseInt(VERSION_FILE.exec(name)?.[1] ?? '', 36);
    const stat = Number.isNaN(at) ? null : await fsp.stat(path.join(dir, name)).catch(() => null);
    if (stat !== null) {
      found.push({ id: name.slice(0, -'.md'.length), at, origin: 'found', bytes: stat.size });
    }
  }
  return found.sort((a, b) => a.at - b.at);
}

/** The versions of the note folder `dir`, oldest first; rejects when their list is there and cannot be read. */
export async function readEntries(dir: string, { forWriting }: ReadForWriting = {}): Promise<NoteHistoryEntry[]> {
  const file = path.join(dir, 'entries.json');
  const entries = await readStoredList(file, isEntries);
  if (entries.kind === 'ok') {
    return entries.value;
  }
  if (entries.kind === 'damaged' && forWriting === true) {
    await setListAside(file);
  }
  return versionsFound(dir);
}

/** Moves one version's file; false when it is not there. One that cannot be moved is copied, else this rejects. */
async function carryVersion(from: string, to: string): Promise<boolean> {
  try {
    await fsp.rename(from, to).catch(() => fsp.copyFile(from, to));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

/**
 * Moves every version of `fromDir` into `intoDir` and removes `fromDir` (req-215): the two lists merged in time
 * order, so a note moved onto a path whose earlier note left a history keeps both instead of erasing one.
 */
export async function mergeVersions(fromDir: string, intoDir: string, replace: ReplaceFile): Promise<void> {
  const carried: NoteHistoryEntry[] = [];
  await fsp.mkdir(intoDir, { recursive: true });
  const present = await readEntries(intoDir, { forWriting: true });
  for (const entry of await readEntries(fromDir)) {
    if (await carryVersion(path.join(fromDir, `${entry.id}.md`), path.join(intoDir, `${entry.id}.md`))) {
      carried.push(entry);
    }
  }
  const merged = [...carried, ...present].sort((a, b) => a.at - b.at);
  await replace(path.join(intoDir, 'entries.json'), JSON.stringify(merged));
  await fsp.rm(fromDir, { recursive: true, force: true });
}

/** The origin prefix of a crew worker's write (req-215, `worker:<Name>`). */
export const WORKER_ORIGIN_PREFIX = 'worker:';

/**
 * The versions `maxPerFile` keeps, oldest first: the newest ones, but the newest version a crew worker did not
 * replace is pinned (req-215) — a worker's many writes never push the owner's last own text out of the history.
 */
function newestKept(fresh: readonly NoteHistoryEntry[], maxPerFile: number): NoteHistoryEntry[] {
  const kept = fresh.slice(Math.max(0, fresh.length - maxPerFile));
  const pinned = [...fresh].reverse().find((e) => !e.origin.startsWith(WORKER_ORIGIN_PREFIX));
  if (pinned === undefined || maxPerFile <= 0 || kept.includes(pinned)) {
    return kept;
  }
  return [pinned, ...kept.slice(1)];
}

/** Removes the versions the limits no longer allow at `now`; returns the survivors. */
export async function prune(dir: string, entries: readonly NoteHistoryEntry[], limits: NoteHistoryLimits, now: number): Promise<NoteHistoryEntry[]> {
  const oldest = now - limits.keepDays * DAY_MS;
  const fresh = entries.filter((e) => e.at >= oldest);
  const kept = newestKept(fresh, limits.maxPerFile);
  const keep = new Set(kept.map((e) => e.id));
  for (const entry of entries) {
    if (!keep.has(entry.id)) {
      await fsp.rm(path.join(dir, `${entry.id}.md`), { force: true });
    }
  }
  return kept;
}
