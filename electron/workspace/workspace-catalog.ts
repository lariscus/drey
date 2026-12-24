import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  PIA_ACCESS_INITIAL,
  PIA_MAIN_SOURCE,
  WORKSPACE_FILE,
  WORKSPACE_TICKETS_DIR,
  fileUnreadable,
  foldersUnreadable,
  foreignUnreadable,
  headerUnreadable,
  parseWorkspace,
  denyUnreadable,
  piaUnreadable,
  resolveSourcePath,
  type RuledWorkspace,
  type WorkspaceDefinition,
} from '../../packages/workspace/src/index';
import type { VaultRegistration } from '../../shared/ipc-api';
import type { WorkspaceSourceView, WorkspaceView } from '../../shared/ipc/workspace';
import type { WorkspaceVaultState } from '../vault-manager';
import { folderKey, type WorkspaceConfigFile, type WorkspaceDeviceEntry } from './workspace-config-file';
import { rulesOf } from './access-lists';
import { closingUnreadable } from './definition-guard';
import { placesNow, rememberedOf } from './last-read';
import { notesOf, openProject } from './notes-folder';
import { gitHead, localGitState } from './local-git-state';

/** One known workspace, read from its definition. */
export interface CatalogEntry {
  readonly mainFolder: string;
  /** Where this device keeps it: the definition's place and each source's folder. */
  readonly device: WorkspaceDeviceEntry;
  /** The absolute definition file (`.drey/workspace.md` in the main folder or a repository). */
  readonly definitionFile: string;
  readonly definition: WorkspaceDefinition;
  readonly problems: readonly string[];
  /** The main folder is on this device. */
  readonly exists: boolean;
  /** The file is gone, and `definition` is what it held when it was read last, whole: a change may write it again. */
  readonly kept?: true;
  /** The file is there and its header could be read: this device remembers what it says. */
  readonly fresh?: true;
}

/** The workspaces, their views, and what the vault manager is handed. */
export interface CatalogRead {
  readonly entries: readonly CatalogEntry[];
  readonly views: readonly WorkspaceView[];
  readonly vaultState: WorkspaceVaultState;
  /** The id map with any id minted for a new folder; persisted by the caller when it changed. */
  readonly ids: Readonly<Record<string, string>>;
  readonly idsChanged: boolean;
}

function mintVaultId(): string {
  // The vault manager's format: 10 hex chars after a `v`, no `:` (docKeys rely on that).
  return `v${crypto.randomBytes(5).toString('hex')}`;
}

/** The id of a folder that was never here: the same at each read, and not kept, so that a kept one says it was. */
function idOfUnseen(key: string): string {
  return `v${crypto.createHash('sha256').update(key).digest('hex').slice(0, 10)}`;
}

/**
 * Where a source sits on this device (req-508): the device's own path first, else the
 * definition's relative layout hint resolved against the main folder, else `<main>/<name>`
 * (where a clone lands).
 */
export function sourceFolder(device: WorkspaceDeviceEntry, name: string, written?: string): string {
  const own = device.paths[name];
  if (own !== undefined) {
    return path.resolve(own);
  }
  if (written !== undefined && written.trim() !== '') {
    return path.resolve(resolveSourcePath(device.mainFolder, written));
  }
  return path.resolve(device.mainFolder, name);
}

/** The definition file of a workspace on this device: in the main folder, or in the named repository. */
export function definitionFileOf(device: WorkspaceDeviceEntry): string {
  const home = device.definitionIn === 'main' ? device.mainFolder : sourceFolder(device, device.definitionIn);
  return path.join(home, WORKSPACE_FILE);
}

/**
 * Reads one workspace's `.drey/workspace.md`. A file that is out of reach (gone, empty, on a drive that is away) yields
 * what `last` held, else what this device remembers, else the known id and name. Its lists cannot be read then, so the
 * workspace is closed in every case, with each folder that is known of it.
 */
export function readEntry(device: WorkspaceDeviceEntry, last?: CatalogEntry): CatalogEntry {
  const exists = fs.existsSync(device.mainFolder);
  const file = definitionFileOf(device);
  const here = { mainFolder: device.mainFolder, device, definitionFile: file, exists };
  const text = textOf(file);
  if (text === null) {
    if (exists && last !== undefined && (last.kept === true || !closingUnreadable(last.problems))) {
      const { fresh: _fresh, ...held } = last;
      return { ...held, ...here, problems: [fileUnreadable(file)], kept: true };
    }
    const remembered = rememberedOf(device);
    const unknown = `, so the workspace "${device.name}" is closed. Its other folders are not known on this device yet: one that another workspace holds too is judged by that workspace alone until the file is back.`;
    const definition = remembered ?? parseWorkspace('', { id: device.id, name: device.name }).definition;
    return { ...here, definition, problems: [fileUnreadable(file, remembered === null ? unknown : '.')] };
  }
  const { definition, problems } = parseWorkspace(text, { id: device.id, name: device.name });
  if (headerUnreadable(problems)) {
    return { ...here, definition: rememberedOf(device) ?? definition, problems };
  }
  if (foldersUnreadable(problems)) {
    // The folders it had last stay closed with it.
    return { ...here, definition: { ...definition, folders: rememberedOf(device)?.folders ?? definition.folders }, problems };
  }
  return { ...here, definition, problems, fresh: true };
}

/** The file's text; null when there is none to read, an empty one included (a write cut off). */
function textOf(file: string): string | null {
  try {
    const text = fs.readFileSync(file, 'utf8');
    return text.trim() === '' ? null : text;
  } catch {
    return null;
  }
}

/** Builds the views and the vault manager's state from the config and the definitions. */
export function readCatalog(config: WorkspaceConfigFile, entries: readonly CatalogEntry[]): CatalogRead {
  const ids: Record<string, string> = { ...config.ids };
  let idsChanged = false;
  const idFor = (folder: string, exists: boolean): string => {
    const key = folderKey(folder);
    let id = ids[key];
    if (id === undefined && !exists) {
      return idOfUnseen(key);
    }
    if (id === undefined) {
      id = mintVaultId();
      ids[key] = id;
      idsChanged = true;
    }
    return id;
  };
  const open = openProject(config, config.activeWorkspaceId);
  const active = entries.find((e) => e.definition.id === open);
  const registrations = new Map<string, VaultRegistration>();
  const views = entries.map((entry): WorkspaceView => {
    const sources = sourcesOf(entry, idFor);
    const notes = notesOf(config, entry.definition.id);
    return {
      id: entry.definition.id,
      ...(notes === undefined ? {} : { notes }),
      name: entry.definition.name,
      color: entry.definition.color,
      icon: entry.definition.icon,
      mainFolder: entry.mainFolder,
      definitionIn: entry.device.definitionIn,
      definitionFile: entry.definitionFile,
      ticketStore: path.join(entry.mainFolder, WORKSPACE_TICKETS_DIR),
      active: entry === active,
      exists: entry.exists,
      purpose: entry.definition.purpose,
      sources,
      ...(entry.definition.docs !== undefined ? { docs: entry.definition.docs } : {}),
      ...(entry.definition.chats !== undefined ? { chats: entry.definition.chats } : {}),
      noteFolders: noteFoldersOf(entry.definition),
      deny: entry.definition.deny ?? [],
      pia: entry.definition.pia ?? PIA_ACCESS_INITIAL,
      ...(entry.definition.foreign !== undefined ? { foreign: entry.definition.foreign } : {}),
      ...(entry.definition.language !== undefined ? { language: entry.definition.language } : {}), // req-934
      problems: entry.problems,
    };
  });
  // One registration per folder, its name unique across every workspace and stable whichever is
  // active (the crew finds a folder by its registered name, `vaults.registered`): the first
  // workspace in this device's list names a shared folder, a clash gets `-2`, `-3` ….
  const used = new Set<string>();
  for (const view of views) {
    for (const source of view.sources) {
      if (!registrations.has(source.vaultId)) {
        let name = source.name;
        for (let n = 2; used.has(name); n++) {
          name = `${source.name}-${n}`;
        }
        used.add(name);
        registrations.set(source.vaultId, { id: source.vaultId, name, path: path.resolve(source.path) });
      }
    }
  }
  const activeView = views.find((v) => v.active);
  const main = activeView?.sources[0];
  return {
    entries,
    views,
    vaultState: {
      all: [...registrations.values()],
      visible: visibleOf(activeView?.sources ?? [], views.find((v) => v.notes !== undefined)?.sources[0]),
      activeVaultId: main !== undefined && main.exists ? main.vaultId : null,
      registered: views.map((view) => registeredOf(view, registrations)),
    },
    ids,
    idsChanged,
  };
}

/**
 * The active workspace's folders as the vault manager shows them, each once (req-646): a main folder
 * that is also a repository (an existing repository used as the workspace folder) stays its main root. The notes
 * folder joins them, or is marked where the project holds it too; the other folders of its own workspace do not.
 */
function visibleOf(sources: readonly WorkspaceSourceView[], notes: WorkspaceSourceView | undefined): WorkspaceVaultState['visible'] {
  const shown = new Map<string, WorkspaceSourceView['kind']>();
  for (const source of sources) {
    if (!shown.has(source.vaultId)) {
      shown.set(source.vaultId, source.kind);
    }
  }
  if (notes !== undefined && !shown.has(notes.vaultId)) {
    shown.set(notes.vaultId, 'folder');
  }
  return [...shown].map(([id, kind]) => ({ id, kind, ...(id === notes?.vaultId ? { notes: true as const } : {}) }));
}

function sourcesOf(entry: CatalogEntry, idFor: (folder: string, exists: boolean) => string): WorkspaceSourceView[] {
  const def = entry.definition;
  const resolve = (name: string, written: string | undefined): { path: string; exists: boolean; located: boolean } => {
    const folder = sourceFolder(entry.device, name, written);
    return { path: folder, exists: fs.existsSync(folder), located: entry.device.paths[name] !== undefined };
  };
  const main: WorkspaceSourceView = {
    name: def.name,
    kind: 'main',
    path: entry.mainFolder,
    written: '.',
    exists: entry.exists,
    located: false,
    vaultId: idFor(entry.mainFolder, entry.exists),
    ...placesNow(entry.device, { key: PIA_MAIN_SOURCE, path: entry.mainFolder }, rulesOf(def)),
  };
  const folders = def.folders.map((folder): WorkspaceSourceView => {
    const where = resolve(folder.name, folder.path);
    const readOnly = folder.readOnly === true;
    // req-703: Drey sees whether a folder is a Git repository — nothing about it is stored. A folder that is
    // not on this device yet counts as one when it has a URL to clone, or when it was never told apart (a missing path).
    const isGit = where.exists ? gitHead(where.path) !== null || fs.existsSync(path.join(where.path, '.git')) : folder.url !== undefined;
    const kind = readOnly ? 'reference' : isGit ? 'repository' : 'folder';
    const base = { name: folder.name, kind, ...where, ...placesNow(entry.device, { key: folder.name, path: where.path }, rulesOf(def)), written: folder.path ?? '', vaultId: idFor(where.path, where.exists), ...(readOnly ? { readOnly: true as const } : {}), ...(isGit ? { git: true as const } : {}) } as const;
    if (!isGit) {
      return base;
    }
    const local = folder.url === undefined && where.exists && !readOnly ? localGitState(where.path) : null;
    // req-645: a repository whose entry names no branch works on the one its HEAD names, never an assumed `main`.
    const head = where.exists ? gitHead(where.path) : null;
    const branch = folder.branch ?? head?.branch;
    return {
      ...base,
      ...(folder.url !== undefined ? { url: folder.url } : {}),
      ...(branch !== undefined ? { branch } : {}),
      ...(head?.unborn === true ? { unborn: true as const } : {}),
      ...(local !== null ? { localGit: local } : {}),
    };
  });
  return [main, ...folders];
}

/** A view as Drey Service and the board receive it (`workspaces.registered`). */
function registeredOf(view: WorkspaceView, registrations: ReadonlyMap<string, VaultRegistration>): RuledWorkspace {
  return {
    id: view.id,
    name: view.name,
    color: view.color,
    icon: view.icon,
    purpose: view.purpose,
    active: view.active,
    ...(view.notes !== undefined ? { notes: view.notes } : {}),
    ticketStore: view.ticketStore,
    // Drey Service starts nothing on lists this file has left behind.
    definitionFile: view.definitionFile,
    ...(view.docs !== undefined ? { docs: view.docs } : {}),
    ...(view.chats !== undefined ? { chats: view.chats } : {}),
    // req-817: the right travels with the workspace, so the engine's gate reads what the card set.
    ...(view.pia !== undefined ? { pia: view.pia } : {}),
    ...(view.foreign !== undefined ? { foreign: view.foreign } : {}),
    ...(foreignUnreadable(view.problems) ? { foreignUnreadable: true as const } : {}),
    // Review of milestone 896: a list Drey could not read whole starts no crew run.
    ...(piaUnreadable(view.problems) ? { piaUnreadable: true as const } : {}),
    ...(view.language !== undefined ? { language: view.language } : {}),
    // D-262: the deny list travels too, so the phone's notes view refuses what main's readers refuse.
    ...(view.deny !== undefined && view.deny.length > 0 ? { deny: view.deny } : {}),
    // D-321: a deny list Drey could not read whole starts no crew run.
    ...(denyUnreadable(view.problems) ? { denyUnreadable: true as const } : {}),
    sources: view.sources.map((s) => ({
      name: s.name,
      kind: s.kind,
      path: s.path,
      vaultId: s.vaultId,
      vaultName: registrations.get(s.vaultId)?.name ?? s.name,
      exists: s.exists,
      ...(s.real !== undefined ? { real: s.real } : {}),
      ...(s.inner !== undefined ? { inner: s.inner } : {}),
      ...(s.url !== undefined ? { url: s.url } : {}),
      ...(s.branch !== undefined ? { branch: s.branch } : {}),
    })),
  };
}

/** The definition's `daily:` / `templates:` / `prompts:` (req-600), only the keys it names. */
function noteFoldersOf(definition: WorkspaceDefinition): WorkspaceView['noteFolders'] {
  return {
    ...(definition.daily !== undefined ? { daily: definition.daily } : {}),
    ...(definition.templates !== undefined ? { templates: definition.templates } : {}),
    ...(definition.prompts !== undefined ? { prompts: definition.prompts } : {}),
  };
}
