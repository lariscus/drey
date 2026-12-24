import { app } from 'electron';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { lastReadOf, type LastRead } from './last-read';
import { openProject, readNotesKey } from './notes-folder';
import { atomicWriteFileSync, readHeldSync } from '../safe-file';
import { unknownKeysOf } from '../../shared/config/unknown-keys';

/** One workspace as this device knows it: where its folders are here. */
export interface WorkspaceDeviceEntry {
  readonly id: string;
  /** The name last read from the definition, to name the workspace while its file is out of reach. */
  readonly name: string;
  readonly mainFolder: string;
  /** Where the definition is kept: `main`, or the name of one of the workspace's repositories. */
  readonly definitionIn: string;
  /** Source name → its absolute folder on this device (a clone, an added folder, a located one). */
  readonly paths: Readonly<Record<string, string>>;
  /** Source name → where it lay before another folder was used in its place: should it turn up, its id is found by that. */
  readonly earlier?: Readonly<Record<string, string>>;
  /** What was read last of its file, for as long as that is out of reach. */
  readonly lastRead?: LastRead;
  /** It is the notes folder and nothing else: no project (`notes-folder.ts`). */
  readonly notesOnly?: true;
}

/**
 * `<userData>/workspace-config.json` v2 (ADR-0116, req-508): everything that is
 * per device and never travels — where new workspaces are made, the main folder of each
 * workspace, where its definition is kept, the absolute folder of each source, the active
 * workspace, and the vault id each folder carries here (ids are minted per device). The
 * definition itself (`.drey/workspace.md`) holds only portable content. Version 1 is not
 * read (no migration, owner 2026-11-24): a device with only a v1 file works in plain vaults
 * until its first *New workspace…*.
 */
export interface WorkspaceConfigFile {
  readonly version: 2;
  /** The folder new workspaces are made in (`%USERPROFILE%\Drey` unless changed). */
  readonly newWorkspacesIn: string;
  readonly workspaces: readonly WorkspaceDeviceEntry[];
  readonly activeWorkspaceId: string | null;
  /** The workspace whose main folder is the notes folder, beside every project (ADR-0149); absent = none chosen. */
  readonly notesWorkspaceId?: string;
  /** Folder key (resolved, forward slashes, lower-cased) → vault id on this device. */
  readonly ids: Readonly<Record<string, string>>;
}

/** `%USERPROFILE%\Drey` — outside `Documents`, which OneDrive often redirects. */
export function defaultNewWorkspacesIn(): string {
  return path.join(os.homedir(), 'Drey');
}

export function emptyWorkspaceConfig(): WorkspaceConfigFile {
  return { version: 2, newWorkspacesIn: defaultNewWorkspacesIn(), workspaces: [], activeWorkspaceId: null, ids: {} };
}

export const workspaceConfigPath = (): string => path.join(app.getPath('userData'), 'workspace-config.json');

/** The key a folder's id is kept under: resolved, forward slashes, case folded. */
export function folderKey(folder: string): string {
  return path.resolve(folder).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/**
 * `ids` with those the folders had before this device had workspaces: the earlier versions, drafts and tabs of a
 * folder's notes are kept under its id. The same object when there is nothing to add.
 */
export function withPlainIds(ids: Readonly<Record<string, string>>, plain: readonly { readonly id: string; readonly path: string }[]): Readonly<Record<string, string>> {
  const out: Record<string, string> = { ...ids };
  const taken = new Set(Object.values(ids));
  let added = false;
  for (const { id, path: folder } of plain) {
    const key = folderKey(folder);
    if (out[key] === undefined && !taken.has(id)) {
      out[key] = id;
      taken.add(id);
      added = true;
    }
  }
  return added ? out : ids;
}

/** What this device holds of the file: none (a version 1 file is not read), its content, or why it cannot be read. */
export type StoredWorkspaceConfig = { readonly kind: 'none' } | { readonly kind: 'ok'; readonly config: WorkspaceConfigFile } | { readonly kind: 'unread'; readonly reason: string };

/**
 * Reads the file whole or not at all: a workspace left out would leave its folders without their marks. A file that
 * cannot be read stays where it is, so the next start says so again. `read` waits for a held file unless told otherwise.
 */
export function readWorkspaceConfig(file = workspaceConfigPath(), read: (file: string) => string = readHeldSync): StoredWorkspaceConfig {
  const stored = storedValue(file, read);
  if (stored.kind !== 'ok') {
    return stored;
  }
  const { value, workspaces } = stored;
  const active = typeof value['activeWorkspaceId'] === 'string' ? value['activeWorkspaceId'] : null;
  const newIn = typeof value['newWorkspacesIn'] === 'string' && value['newWorkspacesIn'].trim() !== '' ? value['newWorkspacesIn'] : defaultNewWorkspacesIn();
  const notes = readNotesKey(value['notesWorkspaceId'], workspaces);
  const activeWorkspaceId = openProject({ workspaces, ...notes }, active);
  return { kind: 'ok', config: { version: 2, newWorkspacesIn: newIn, workspaces, activeWorkspaceId, ...notes, ids: flatStrings(value['ids']) } };
}

type StoredValue = Exclude<StoredWorkspaceConfig, { kind: 'ok' }> | { readonly kind: 'ok'; readonly value: Record<string, unknown>; readonly workspaces: readonly WorkspaceDeviceEntry[] };

/** The file as it stands, with every key it holds. */
function storedValue(file: string, read: (file: string) => string): StoredValue {
  let value: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(read(file).replace(/^\uFEFF/, ''));
    value = parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? { kind: 'none' } : { kind: 'unread', reason: error instanceof Error ? error.message : String(error) };
  }
  if (value['version'] === 1) {
    return { kind: 'none' };
  }
  const listed = value['version'] === 2 && Array.isArray(value['workspaces']) ? (value['workspaces'] as unknown[]) : null;
  const workspaces = listed?.flatMap(entryOf) ?? [];
  if (listed === null || workspaces.length < listed.length) {
    return { kind: 'unread', reason: listed === null ? 'it holds no list of workspaces' : 'a workspace in it does not say where its folders are' };
  }
  return { kind: 'ok', value, workspaces };
}

const FILE_KEYS: ReadonlySet<string> = new Set<keyof WorkspaceConfigFile>(['version', 'newWorkspacesIn', 'workspaces', 'activeWorkspaceId', 'notesWorkspaceId', 'ids']);
const ENTRY_KEYS: ReadonlySet<string> = new Set<keyof WorkspaceDeviceEntry>(['id', 'name', 'mainFolder', 'definitionIn', 'paths', 'earlier', 'lastRead', 'notesOnly']);

/**
 * What a newer Drey keeps in the same file, or in the entry of a workspace that is still there, stays. A file that
 * cannot be read stays as it is, and nothing is written over it: it may hold what someone just wrote by hand.
 */
export function writeWorkspaceConfig(config: WorkspaceConfigFile, file = workspaceConfigPath()): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const stored = storedValue(file, readHeldSync);
  if (stored.kind === 'unread') {
    throw new Error('Nothing was saved: workspace-config.json was changed and cannot be read. Repair or delete it, then try again.');
  }
  const old = stored.kind === 'ok' ? stored.value : {};
  const oldEntries = (Array.isArray(old['workspaces']) ? old['workspaces'] : []) as (Record<string, unknown> | null)[];
  const workspaces = config.workspaces.map((entry) => ({ ...entry, ...unknownKeysOf(oldEntries.find((o) => o?.['id'] === entry.id) ?? {}, ENTRY_KEYS) }));
  atomicWriteFileSync(file, JSON.stringify({ ...config, workspaces, ...unknownKeysOf(old, FILE_KEYS) }, null, 2));
}

function entryOf(raw: unknown): WorkspaceDeviceEntry[] {
  const item = (raw ?? {}) as Record<string, unknown>;
  if (typeof item['mainFolder'] !== 'string' || typeof item['id'] !== 'string' || !stringsOnly(item['paths'])) {
    return [];
  }
  const definitionIn = typeof item['definitionIn'] === 'string' && item['definitionIn'] !== '' ? item['definitionIn'] : 'main';
  return [
    {
      id: item['id'],
      name: typeof item['name'] === 'string' ? item['name'] : item['id'],
      mainFolder: item['mainFolder'],
      definitionIn,
      paths: flatStrings(item['paths']),
      ...(Object.keys(flatStrings(item['earlier'])).length === 0 ? {} : { earlier: flatStrings(item['earlier']) }),
      ...lastReadOf(item['lastRead']),
      ...(item['notesOnly'] === true ? { notesOnly: true as const } : {}),
    },
  ];
}

const stringsOnly = (raw: unknown): boolean => raw === undefined || (raw !== null && typeof raw === 'object' && Object.values(raw).every((value) => typeof value === 'string'));

function flatStrings(raw: unknown): Record<string, string> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {};
  }
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string'));
}
