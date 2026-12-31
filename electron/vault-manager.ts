import { app, dialog, shell } from 'electron';
import { spawn } from 'node:child_process';
import { isUtf8 } from 'node:buffer';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import {
  assetFileName,
  ATTACHMENTS_DIR,
  imageExtension,
  sanitizedAssetFileName,
} from '../shared/asset-name';
import { cappedBody } from '../shared/capped-body';
import { unknownKeysOf } from '../shared/config/unknown-keys';
import { sidecarPathFor } from '../shared/sidecar';
import { isCommentFile, reviewSidecarPathFor, type CommentFiles, type CommentTrip, type SidecarChange } from '../shared/review';
import { commentFilesOn, retargetUnder } from './review-sidecar-files';
import { VaultFileContent, VaultFileEntry, VaultRegistration, VaultStatus, type SystemClipboardRefusal, type CommentsLeftEvent, type VaultSourceKind } from '../shared/ipc-api';
import { unreadWorkspaces, type RuledWorkspace } from '../packages/workspace/src/registered';
import type { NoteListingGaps, SweptNote } from '../shared/plugin-api';
import { DEFAULT_CHATS_DIR, normalizeChatsDir } from '../shared/structural-folders';
import { realsWithin, realWithin } from '../packages/workspace/src/deny/real-place';
import { readOnlyFolderInside, readOnlyFolderOf, type ChangeOf, type MarkedFolder } from './read-only-folders';
import { uniqueCopyName } from '../shared/unique-name';
import { removeEntryFromDisk, type DeleteMode } from './trash-delete';
import { NOTE_FILE } from '../shared/wikilinks';
import type { NoteHistoryStore } from '../packages/workspace/src/note-history/note-history-store';
import { NoteChangedError } from '../shared/note-changed';
import { GuardedNoteWriter, type NoteWriteOutcome } from '../packages/workspace/src/note-history/guarded-note-writer';
import { assertUtf8File, isOtherEncoding } from '../packages/workspace/src/note-history/other-encoding';
import { readSingleLinkBytes, readSingleLinkText } from '../packages/workspace/src/deny/single-link-read';
import type { NoteLocks } from '../packages/workspace/src/note-history/note-locks';
import { copyWhole, putInFolder, removeMadeFolders } from '../packages/workspace/src/undo-made';
import { OwnWriteLedger } from './own-write-ledger';
import type { FolderMarks, FolderStep } from './workspace';
import { inOwnersWords } from './other-encoding';
import { keepVersionOf } from './keep-version';
import { i18n } from '../shared/i18n';
import { refocusRenderer } from './focus';
import { openDocumentInDefaultProgram } from './open-document';
import { userEnvironment } from '../shared/node/program-search';
import {
  atomicWriteFile,
  atomicWriteFileSync,
  isEntryInUseError,
  readJsonObjectGuarded,
  renameWithRetry,
  retryWhileHeld,
} from './safe-file';
import { VaultEntryInUseError, type VaultEntryHolds } from './vault-entry-in-use';
import { GitIgnoredPaths } from '../packages/workspace/src/git-ignore/git-ignored-paths';
import type { PlannedMove } from '../shared/rename-vault';
import { isGone, listNotes, listSearchableNotes, readTree, type SearchableNotes } from './vault-listing';
import { isReservedRootName } from './vault-scan-rules';
import { isPerfProbe, perfTrace } from './perf-trace';
import { brokenMoves, caseStagingOf, isLeftBehind, movingNameOf, originOfStaged, whileStaged } from './staged-moves';

/** The folders of the notes folder, as its workspace file or this device names them. */
interface NotesFolders {
  readonly daily: string;
  readonly templates: string;
}

/**
 * `vault-config.json` v2 (ADR-0051): every registered vault plus which one
 * is active. Any other shape reads as an empty registry (req-478).
 */
interface VaultRegistryFile {
  version: 2;
  vaults: VaultRegistration[];
  activeVaultId: string | null;
}

const REGISTRY_KEYS: ReadonlySet<string> = new Set<keyof VaultRegistryFile>(['version', 'vaults', 'activeVaultId']);

export interface BinaryWriteOptions {
  /** The bytes the file must still hold for this write. */
  readonly replaces?: Uint8Array;
}

/** How a text write names itself and, for a guarded save, the mtime its tab last saw (ADR-0060). */
export interface VaultWriteOptions {
  readonly origin?: string;
  readonly throttled?: boolean;
  readonly baseModifiedMs?: number;
  /** A file that is gone is answered as `gone` and not made anew. */
  readonly mustExist?: boolean;
  /** A new file: one that is there by now is never replaced. */
  readonly mustBeNew?: boolean;
}

type StampedNote = SweptNote['stamp'] & { readonly path: string };

/** Cap for a downloaded web image (`saveAssetFromUrl`). */
const MAX_ASSET_BYTES = 25 * 1024 * 1024;

const configFilePath = (): string => path.join(app.getPath('userData'), 'vault-config.json');

/** Writes a file only where nothing stands yet; false: something does. A failed write leaves nothing behind. */
async function writeNewFile(file: string, bytes: Uint8Array): Promise<boolean> {
  try {
    await fsp.writeFile(file, bytes, { flag: 'wx' });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      return false;
    }
    await fsp.rm(file, { force: true }).catch(() => undefined);
    throw error;
  }
}

function mintVaultId(): string {
  // 10 hex chars -- URL/filesystem-safe, no `:` (the docKey and ledger key
  // formats rely on that), collision-practically-free.
  return `v${crypto.randomBytes(5).toString('hex')}`;
}

function readRegistryFile(): VaultRegistryFile {
  const stored = readJsonObjectGuarded(configFilePath());
  // First run, or an unusable file (`safe-file.ts` keeps and reports it): an empty registry.
  return stored.kind === 'ok' ? parseRegistry(stored.value) : { version: 2, vaults: [], activeVaultId: null };
}

function parseRegistry(stored: Record<string, unknown>): VaultRegistryFile {
  const parsed = stored as Partial<VaultRegistryFile>;
  if (parsed.version === 2 && Array.isArray(parsed.vaults)) {
    const vaults = parsed.vaults.filter(
      (v): v is VaultRegistration =>
        typeof v?.id === 'string' &&
        typeof v?.name === 'string' &&
        typeof v?.path === 'string',
    );
    const activeVaultId =
      typeof parsed.activeVaultId === 'string' && vaults.some((v) => v.id === parsed.activeVaultId)
        ? parsed.activeVaultId
        : null;
    return { version: 2, vaults, activeVaultId };
  }
  return { version: 2, vaults: [], activeVaultId: null };
}

function writeRegistryFile(registry: VaultRegistryFile): void {
  const filePath = configFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  // What a newer Drey keeps in the same file stays.
  const stored = readJsonObjectGuarded(filePath);
  const kept = stored.kind === 'ok' ? unknownKeysOf(stored.value, REGISTRY_KEYS) : {};
  atomicWriteFileSync(filePath, JSON.stringify({ ...registry, ...kept }, null, 2));
}

/**
 * True when `b` is occupied but only by `a` itself: on a case-insensitive
 * filesystem (Windows' and macOS' defaults) a case-only rename
 * ("Concepts" -> "concepts", D-74) resolves the new name to the very
 * entry being renamed. dev+ino say "same file"; on a case-sensitive
 * volume two entries that differ only in case are genuinely different
 * files and stay a conflict.
 */
export function isSameEntryAs(a: string, b: string): boolean {
  // A case-only rename is the same path apart from case (D-74); two different names are never one entry (D-124).
  if (path.resolve(a).toLowerCase() !== path.resolve(b).toLowerCase()) {
    return false;
  }
  try {
    // BigInt stats: an NTFS file id is 64 bits, and as a number two different files can round to the same `ino`
    // (7 of 2000 pairs measured on 2026-11-19) — a rename onto an existing note then went through and replaced it.
    const source = fs.statSync(a, { bigint: true });
    const target = fs.statSync(b, { bigint: true });
    return source.dev === target.dev && source.ino === target.ino;
  } catch {
    return false;
  }
}

/** Whether an entry stands at `target`, a link that leads nowhere included; throws when the disk does not say: that is not a free name. */
export function isTaken(target: string): boolean {
  try {
    return fs.lstatSync(target, { throwIfNoEntry: false }) !== undefined;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOTDIR') {
      return false;
    }
    throw error;
  }
}

/**
 * The two-step rename a case-only change needs (D-74): out of the old
 * name into a staging name, then into the new casing. A single
 * `fsp.rename` cannot express it on a case-insensitive filesystem -- the
 * target name "exists" (it is the source) -- and a failure in between
 * rolls the entry back under its old name rather than losing it.
 */
async function renameCaseOnly(from: string, to: string, staging = caseStagingOf(from)): Promise<void> {
  await whileStaged(staging, async () => {
    try {
      await renameWithRetry(from, staging);
      await fsp.rename(staging, to);
    } catch (error) {
      await fsp.rename(staging, from).catch(() => undefined);
      throw error;
    }
  });
}

/**
 * Copies the staged entry to its place in the other vault and removes it. When either fails the entry gets its old
 * name back; when that fails too, the error says where it is until the next listing of the vault tries again.
 */
async function moveStaged(from: string, staging: string, to: string): Promise<void> {
  let copied = false;
  try {
    await putInFolder(to, () => copyWhole(staging, to));
    copied = true;
    await fsp.rm(staging, { recursive: true, force: true, maxRetries: 3 });
  } catch (error) {
    // No partial copy is left behind; the source goes back where it was.
    const back = await renameWithRetry(staging, from).then(() => true, () => false);
    if (back && !copied) {
      throw error;
    }
    const reason = error instanceof Error ? error.message : String(error);
    const said = copied ? `"${path.basename(from)}" was copied, but could not be removed from its old place` : 'The move broke off';
    throw new Error(back ? `${said}: ${reason}` : `${said}: ${reason}. It is kept there as "${path.basename(staging)}".`, { cause: error });
  }
}

/**
 * Vault registration (multi-vault since ADR-0051), the active vault, and
 * per-vault path resolution (docs/architecture/README.md, chapter 5). A
 * vault is just a folder on disk -- this class remembers the registry (in
 * a small per-user config file, not the vault itself -- the vault stays
 * plain files, no database) and reads the folders' contents. No
 * note/frontmatter parsing here; that starts with the editor and tag
 * routing.
 *
 * Every operation takes an optional trailing `vaultId` defaulting to the
 * active vault, so existing single-vault call sites (daily notes, drafts,
 * chats) compile and behave unchanged -- they keep hitting the active
 * vault. A registration whose folder has disappeared (moved drive,
 * OneDrive not mounted) is kept and reported with `exists: false`; the
 * active-vault accessors then behave like "no active vault" so the
 * creating flows fail soft, exactly as the pre-registry version did.
 */
/** What `WorkspaceManager` hands the vault manager (ADR-0116). */
export interface WorkspaceVaultState {
  /** Every source of every known workspace, one registration per folder. */
  readonly all: readonly VaultRegistration[];
  /** The active workspace's sources, main folder first, with their kind, and the notes folder (`notes`). */
  readonly visible: readonly { readonly id: string; readonly kind: VaultSourceKind; readonly notes?: true }[];
  /** The active workspace's main folder, or null (none, or not mounted). */
  readonly activeVaultId: string | null;
  /** Every workspace, resolved on this device — what plugins hand Drey Service (SDK 1.90). */
  readonly registered: readonly RuledWorkspace[];
}

/**
 * The folders no write reaches. The open workspace decides about its own; a folder only other workspaces hold is
 * read only when none of them may write it, so a plugin or a file opened from Explorer changes it no more than the
 * owner could.
 */
function readOnlyVaults(state: WorkspaceVaultState): ReadonlySet<string> {
  const shown = new Set(state.visible.map((v) => v.id));
  const others = state.registered.flatMap((workspace) => workspace.sources).filter((source) => !shown.has(source.vaultId));
  const writable = new Set(others.filter((source) => source.kind !== 'reference').map((source) => source.vaultId));
  return new Set([
    ...state.visible.filter((v) => v.kind === 'reference').map((v) => v.id),
    ...others.map((source) => source.vaultId).filter((id) => !writable.has(id)),
  ]);
}

/** A file or folder of a vault. */
export interface VaultEntryAt {
  readonly vaultId: string;
  readonly path: string;
}

/**
 * What follows the files of a vault: told after an entry has moved or is gone, a folder for everything in it. `gone`
 * also comes where a new file is made: whatever is left of an earlier one of that name is not about it.
 */
export interface EntryFollower {
  moved(from: VaultEntryAt, to: VaultEntryAt): Promise<void>;
  gone(at: VaultEntryAt): Promise<void>;
}

/** An entry the Files panel may copy to the system clipboard, or why not (req-765). */
export type CopyableEntry =
  | { readonly kind: 'ok'; readonly absolutePath: string }
  | { readonly kind: 'refused'; readonly reason: SystemClipboardRefusal };

export class VaultManager {
  private registry: VaultRegistration[];
  private activeVaultId: string | null;
  private marks: FolderMarks | null = null;
  private unread = false;
  /** The vaults as they were while it could not be: a tab opened then names its folder by the id of that time. */
  private meanwhile: readonly VaultRegistration[] = [];
  /** Set in workspace mode (ADR-0116): what shows, each source's kind, the read-only references. */
  private workspace: {
    readonly visible: WorkspaceVaultState['visible'];
    readonly kinds: ReadonlyMap<string, VaultSourceKind>;
    readonly readOnly: ReadonlySet<string>;
    readonly registered: readonly RuledWorkspace[];
    /** Each main folder's chats folder (req-599), by vault id; a folder not listed uses `chats`. */
    readonly chats: ReadonlyMap<string, string>;
  } | null = null;

  /**
   * When present, every mutating method reports itself here so the vault
   * watcher (ADR-0045) can drop the app's own echoes. Optional so test
   * fakes and non-watcher setups construct the manager unchanged.
   */
  private readonly ownWrites?: OwnWriteLedger;

  /**
   * The local note history (ADR-0060): `writeFile` hands it the version a
   * write is about to replace, `renameEntry` keeps it attached to a moved
   * note. Optional for the same reason as the ledger.
   */
  private readonly history?: NoteHistoryStore;

  /**
   * Whatever keeps handles in a vault folder and lets go of them for a
   * folder rename (D-172): the opt-in watcher. Optional like the ledger.
   */
  private readonly holds?: VaultEntryHolds;

  /** Every text write: the save lock, the conflict check, the version, the atomic replace (ADR-0060). */
  private readonly noteWriter: GuardedNoteWriter;

  /** Every change of a comment file, under the save lock of the file it belongs to (ADR-0113). */
  private readonly comments: CommentFiles;
  private commentsLeft: (left: CommentsLeftEvent) => void = () => undefined;
  private follower: EntryFollower | null = null;

  /** `locks`: the save lock Drey Service shares (ADR-0060); absent only in specs of one process. */
  constructor(ownWrites?: OwnWriteLedger, history?: NoteHistoryStore, holds?: VaultEntryHolds, locks?: NoteLocks) {
    this.ownWrites = ownWrites;
    this.history = history;
    this.holds = holds;
    this.noteWriter = new GuardedNoteWriter({
      replace: atomicWriteFile,
      ...(locks !== undefined ? { locks } : {}),
      ...(history !== undefined ? { history } : {}),
    });
    this.comments = commentFilesOn(renameCaseOnly, locks);
    const file = readRegistryFile();
    this.registry = file.vaults;
    this.activeVaultId = file.activeVaultId;
    // Don't trust a stale registration blindly: the folder may have been
    // moved, renamed, or (on OneDrive/an external drive, see
    // specs/roadmap.md) just not mounted yet at this exact moment. Treat
    // it as "no active vault" for this session rather than erroring, but
    // leave the config file itself untouched -- if the path reappears
    // (e.g. a drive gets mounted after launch), the next restart picks it
    // up again.
    if (this.activeVaultId !== null && !fs.existsSync(this.pathOf(this.activeVaultId))) {
      this.activeVaultId = null;
    }
    // The missing-folder guard above deliberately does NOT persist: the
    // registration (and its active flag) must survive so a remounted drive
    // recovers on restart.
  }

  /**
   * The read-only guard of documents a plugin writes through its own engine (SDK 1.44,
   * E14-4c): returns the reason a path may not be changed here, or null. Every mutating
   * route of this class asks it; reading is never refused.
   */
  private mutationGuard: ((vaultId: string, relativePath: string) => string | null) | null = null;
  private documentTitles: ((vaultId: string, relativePath: string, content: string) => string | null) | null = null;

  setMutationGuard(guard: ((vaultId: string, relativePath: string) => string | null) | null): void {
    this.mutationGuard = guard;
  }

  /** What a plugin-owned document is called on screen (D-15, the document routes' `title`). */
  setDocumentTitles(titles: ((vaultId: string, relativePath: string, content: string) => string | null) | null): void {
    this.documentTitles = titles;
  }

  private assertMutable(named: string, relativePath: string, change: ChangeOf = 'content'): void {
    const { id: vaultId, name, path: root } = this.registrationFor(named);
    // Never made anew: an empty folder in its place would pass for the real one, and its tabs would find no files.
    this.existingRootOf(vaultId);
    if (this.workspace?.readOnly.has(vaultId) === true) {
      throw new Error(`${name} is read only.`);
    }
    // A read-only folder may lie in this one, and is no more writable through it than through its own root.
    const around = readOnlyFolderOf(this.markedFolders(), path.resolve(root, relativePath), change);
    if (around !== null) {
      throw new Error(`${around.name} is read only.`);
    }
    const reason = this.mutationGuard?.(vaultId, relativePath.split('\\').join('/')) ?? null;
    if (reason !== null) {
      throw new Error(reason);
    }
  }

  private markedFolders(): MarkedFolder[] {
    const readOnly = this.workspace?.readOnly;
    return readOnly === undefined ? [] : this.registry.map(({ id, name, path: root }) => ({ name, path: root, readOnly: readOnly.has(id) }));
  }

  /** Refuses to take a folder away with a read-only one in it. A rename in its place is none: the inner folder moves along, unchanged and still marked. */
  private assertHoldsNoReadOnly(target: string): void {
    const inside = readOnlyFolderInside(this.markedFolders(), target);
    if (inside !== null) {
      throw new Error(`${inside.name} lies in this folder and is read only.`);
    }
  }

  private persist(): void {
    if (this.workspace !== null) {
      return; // the workspace definitions and workspace-config.json own the registry (ADR-0116)
    }
    writeRegistryFile({ version: 2, vaults: this.registry, activeVaultId: this.activeVaultId });
  }

  /**
   * Workspace mode (ADR-0116, req-494): the registry is every source of every
   * workspace this device knows (one registration per folder, its id stable),
   * handed in by `WorkspaceManager`; `listVaults()` shows the active
   * workspace's sources in its order, the main folder is the active vault, and
   * a reference folder refuses every write ({@link readOnlyVaults}). The legacy
   * `vault-config.json` is no longer written.
   */
  useWorkspace(state: WorkspaceVaultState): void {
    if (this.unread) {
      this.meanwhile = this.registry;
      this.unread = false;
    }
    this.workspace = {
      visible: state.visible,
      kinds: new Map(state.visible.map((v) => [v.id, v.kind] as const)),
      readOnly: readOnlyVaults(state),
      registered: state.registered,
      chats: chatsByVault(state.registered),
    };
    this.registry = [...state.all];
    this.activeVaultId = state.activeVaultId;
  }

  /** The folders of a device without workspaces; none once {@link useWorkspace} has handed in theirs. */
  plainFolders(): readonly VaultRegistration[] {
    return this.workspace === null ? this.registry : [];
  }

  /** The access lists that follow a folder (`workspace/access-marks.ts`), and the workspace files read anew when one changed. */
  useFolderMarks(marks: FolderMarks): void {
    this.marks = marks;
  }

  /** The registry's own edits are the workspace's in workspace mode (Settings → Workspace). */
  private assertLegacyRegistry(): void {
    if (this.workspace !== null) {
      throw new Error('This folder belongs to a workspace: change its folders in Settings → Workspace.');
    }
  }

  /**
   * The registered vaults with their live status. In workspace mode only the
   * active workspace's sources, in its order, each with its `kind`; else every
   * registered vault, in registration order.
   */
  listVaults(): VaultStatus[] {
    const shown =
      this.workspace === null
        ? this.registry
        : this.workspace.visible.flatMap((v) => this.registry.filter((r) => r.id === v.id));
    return shown.map((v) => this.statusOf(v));
  }

  /** Every registration — in workspace mode every source of every workspace (the crew works them all). */
  listAllVaults(): VaultStatus[] {
    return this.registry.map((v) => this.statusOf(v));
  }

  /** The folders only a workspace that is not open holds, `reference` where a write is refused (`ExternalFileGate`). */
  listOtherVaults(): { readonly id: string; readonly path: string; readonly name: string; readonly kind: 'folder' | 'reference' }[] {
    const { workspace } = this;
    return workspace === null
      ? []
      : this.registry
          .filter((v) => !workspace.kinds.has(v.id))
          .map(({ id, path: folder, name }) => ({ id, path: folder, name, kind: workspace.readOnly.has(id) ? 'reference' : 'folder' }));
  }

  /**
   * Every workspace, resolved on this device (ADR-0116); empty before the conversion. Every reader's access is built
   * from this, so a workspace file changed outside Drey counts from here on.
   */
  listWorkspaces(): readonly RuledWorkspace[] {
    this.marks?.refresh();
    return this.unread ? unreadWorkspaces(this.registry) : (this.workspace?.registered ?? []);
  }

  /** The list of workspaces on this device cannot be read: the vaults stay the owner's to work in, and closed to every model until {@link useWorkspace}. */
  closeUnread(): void {
    this.unread = true;
  }

  private notesHome: () => NotesFolders | null = () => null;

  /** Where the notes folder's own folders are read, each time a list is made. */
  useNotesHome(read: () => NotesFolders | null): void {
    this.notesHome = read;
  }

  private statusOf(v: VaultRegistration): VaultStatus {
    const kind = this.workspace?.kinds.get(v.id);
    const notes = v.id === this.notesFolder()?.id ? this.notesHome() : null;
    return {
      ...v,
      exists: fs.existsSync(v.path),
      active: v.id === this.activeVaultId,
      ...(kind !== undefined ? { kind } : {}),
      ...(this.workspace?.visible.some((shown) => shown.id === v.id && shown.notes === true) === true ? { notes: true as const } : {}),
      ...(notes === null ? {} : { dailyDir: notes.daily, templatesDir: notes.templates }),
      ...(this.workspace?.chats.has(v.id) === true ? { chatsDir: this.chatsDirOf(v.id) } : {}),
    };
  }

  /**
   * The chats folder of a vault (req-599): its workspace's `chats:` when it is
   * a main folder that names one, else `chats` (plain vaults, repositories,
   * reference folders). Absent `vaultId` = the active vault.
   */
  chatsDirOf(vaultId?: string | null): string {
    const id = vaultId ?? this.activeVaultId;
    return (id === null ? undefined : this.workspace?.chats.get(id)) ?? DEFAULT_CHATS_DIR;
  }

  getActiveVaultId(): string | null {
    return this.activeVaultId;
  }

  /** The notes folder beside the open project (ADR-0149); null when none is chosen. */
  notesFolder(): VaultRegistration | null {
    const id = this.workspace?.visible.find((v) => v.notes === true)?.id;
    return this.registry.find((v) => v.id === id) ?? null;
  }

  /** Absolute path of the active vault root, or null (none / folder gone). */
  getActiveVaultPath(): string | null {
    if (this.activeVaultId === null) {
      return null;
    }
    const reg = this.pathOf(this.activeVaultId);
    return fs.existsSync(reg) ? reg : null;
  }

  hasVault(vaultId: string): boolean {
    return this.registry.some((v) => v.id === vaultId);
  }

  /**
   * Resolves an optional vault id to a concrete one (default: the active
   * vault) -- for callers that need the id itself, e.g. to stamp an
   * announcement with the vault a write landed in.
   */
  resolveVaultId(vaultId?: string): string {
    return this.registrationFor(vaultId).id;
  }

  /**
   * Opens a native folder picker and registers the chosen folder. The
   * display name defaults to the folder's basename; a folder that is
   * already registered (case-insensitively resolved) is rejected. The
   * first vault ever registered becomes active automatically.
   */
  async addVault(): Promise<VaultRegistration | null> {
    const result = await dialog.showOpenDialog({
      title: 'Add folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    refocusRenderer();
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return this.addVaultAt(result.filePaths[0]);
  }

  /**
   * Registers an existing folder as a vault without a picker (T-0045:
   * the git's one click on *Add as vault* for a repository the scan
   * found under a parent vault). Same rules as {@link addVault}: the
   * name defaults to the folder's basename, an already-registered
   * folder is rejected, the first vault ever registered becomes active.
   */
  addVaultAt(folderPath: string): VaultRegistration {
    this.assertLegacyRegistry();
    const chosen = path.resolve(folderPath);
    const existing = this.registry.find((v) => path.resolve(v.path).toLowerCase() === chosen.toLowerCase());
    if (existing) {
      throw new Error(`That folder was already added as "${existing.name}".`);
    }
    const vault: VaultRegistration = { id: mintVaultId(), name: path.basename(chosen), path: chosen };
    this.registry = [...this.registry, vault];
    if (this.activeVaultId === null) {
      this.activeVaultId = vault.id;
    }
    this.persist();
    return vault;
  }

  /**
   * Removes a vault from the registry. Never touches the folder on disk.
   * Removing the active vault promotes the first remaining one (or none).
   */
  removeVault(vaultId: string): void {
    this.assertLegacyRegistry();
    if (!this.hasVault(vaultId)) {
      return;
    }
    this.registry = this.registry.filter((v) => v.id !== vaultId);
    if (this.activeVaultId === vaultId) {
      this.activeVaultId = this.registry[0]?.id ?? null;
    }
    this.persist();
  }

  /** Renames a vault's display name; id and folder are untouched. */
  renameVault(vaultId: string, name: string): VaultStatus {
    this.assertLegacyRegistry();
    const trimmed = name.trim();
    if (trimmed === '') {
      throw new Error('A folder name cannot be empty.');
    }
    const vault = this.registrationFor(vaultId);
    this.registry = this.registry.map((v) => (v.id === vaultId ? { ...v, name: trimmed } : v));
    this.persist();
    return { ...vault, name: trimmed, exists: fs.existsSync(vault.path), active: vault.id === this.activeVaultId };
  }

  /** Makes `vaultId` the active vault (the default target for new content). */
  setActiveVault(vaultId: string): void {
    this.assertLegacyRegistry();
    this.registrationFor(vaultId); // throws on unknown id
    this.activeVaultId = vaultId;
    this.persist();
  }

  /** Shows the vault's folder in the OS file manager. */
  revealVaultFolder(vaultId: string): void {
    shell.showItemInFolder(this.pathOf(vaultId));
  }

  /**
   * Reveals a vault-relative file/folder in the OS file manager
   * (`shell.showItemInFolder` opens the containing folder with the item
   * selected -- for a folder row, the folder selected in its parent). Only
   * paths resolving inside a registered vault are reachable -- the
   * absolute path never crosses the IPC bridge.
   */
  revealPath(relativePath: string, vaultId?: string): void {
    shell.showItemInFolder(this.resolveInVault(relativePath, vaultId));
  }

  /**
   * Opens a vault file in the program the OS associates with it
   * (ADR-0066) -- only document types on the allowlist, and only a path
   * resolving inside a registered vault.
   */
  async openExternally(relativePath: string, vaultId?: string): Promise<void> {
    await openDocumentInDefaultProgram(this.resolveInVault(relativePath, vaultId));
  }

  /**
   * Opens the OS terminal with its working directory at the vault-relative
   * folder (a file row uses its containing folder). Detached + unref'd, so
   * the terminal outlives the app; spawned by ARG ARRAY with `cwd` -- the
   * path is never interpolated into a shell string. On Windows the first
   * candidate is Windows Terminal; the cmd fallback routes through `start`,
   * because a detached child is created with `DETACHED_PROCESS` and thus
   * never gets a console of its own -- a plain `cmd /K` opened no window.
   */
  async openTerminalIn(dirRelativePath: string, vaultId?: string): Promise<void> {
    const dir = this.resolveInVault(dirRelativePath, vaultId);
    if (process.platform === 'darwin') {
      if (!(await launchTerminal('open', ['-a', 'Terminal', dir]))) {
        throw new Error('Could not open Terminal.');
      }
      return;
    }
    const commandPrompt = process.env['ComSpec'] ?? 'C:\\Windows\\System32\\cmd.exe';
    const candidates: Array<{ cmd: string; args: string[]; cwd?: string; label: string }> =
      process.platform === 'win32'
        ? [
            { cmd: 'wt.exe', args: ['-d', dir], label: 'Windows Terminal' },
            {
              cmd: commandPrompt,
              // The empty-string arg is `start`'s window-title placeholder,
              // keeping `cmd` from being read as the title.
              // By its full path: `start` would look for a bare name in the opened folder first.
              args: ['/c', 'start', '', commandPrompt],
              cwd: dir,
              label: 'cmd',
            },
          ]
        : [
            {
              cmd: 'gnome-terminal',
              args: ['--working-directory=' + dir],
              label: 'gnome-terminal',
            },
            { cmd: 'konsole', args: ['--workdir', dir], label: 'konsole' },
            { cmd: 'kitty', args: ['--directory', dir], label: 'kitty' },
            { cmd: 'xdg-terminal-exec', args: [], cwd: dir, label: 'xdg-terminal-exec' },
          ];
    for (const candidate of candidates) {
      if (await launchTerminal(candidate.cmd, candidate.args, candidate.cwd)) {
        return;
      }
    }
    throw new Error(`No terminal found (tried ${candidates.map((c) => c.label).join(', ')}).`);
  }

  async pickSavePath(suggestedName: string, vaultId?: string): Promise<string | null> {
    const root = path.resolve(this.rootOf(vaultId));
    const name = suggestedName.trim() || 'untitled.md';
    const result = await dialog.showSaveDialog({
      title: 'Save note',
      defaultPath: path.join(root, name),
      filters: [{ name: 'Markdown', extensions: ['md'] }],
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    });
    refocusRenderer();
    if (result.canceled || !result.filePath) {
      return null;
    }
    let chosen = path.resolve(result.filePath);
    if (!chosen.toLowerCase().endsWith('.md')) {
      chosen += '.md';
    }
    if (chosen !== root && !chosen.startsWith(root + path.sep)) {
      throw new Error('The file must be saved inside the folder.');
    }
    return path.relative(root, chosen).split(path.sep).join('/');
  }

  /** The vault's tree. What a broken-off move left behind gets its name back first, so nothing stays out of sight. */
  async listFiles(vaultId?: string): Promise<VaultFileEntry[]> {
    const root = this.existingRootOf(vaultId);
    const read = (left: string[]): Promise<VaultFileEntry[]> => perfTrace.trace('vault', 'tree', () => readTree({ root, others: this.vaultsInside(root) }, left));
    const left: string[] = [];
    const files = await read(left);
    let restored = false;
    for (const staged of left) {
      restored = (await this.restoreStaged(staged, this.registrationFor(vaultId).id)) || restored;
    }
    return restored ? read([]) : files;
  }

  /** Gives a staged entry its name back when that is free, its folder's marks with it; the owner is told either way. */
  private async restoreStaged(staged: string, vaultId: string): Promise<boolean> {
    const origin = originOfStaged(staged);
    if (origin === null || !isLeftBehind(staged)) {
      return false;
    }
    let kept: string | null = null;
    try {
      const folder = (await fsp.lstat(staged)).isDirectory();
      if (fs.existsSync(origin)) {
        kept = 'another entry has its name now';
      } else {
        const relative = this.toRelative(origin, vaultId);
        this.assertMutable(vaultId, relative);
        this.ownWrites?.recordStructural(vaultId, relative);
        await this.withMarks({ from: staged, to: origin, folder }, () => this.moveOnDisk(staged, origin, vaultId, { folder }));
      }
    } catch (error) {
      if (!fs.existsSync(staged)) {
        return false; // Another listing was faster.
      }
      kept = error instanceof Error ? error.message : String(error);
    }
    brokenMoves.add({ staged, origin, kept });
    return kept === null;
  }

  /**
   * The sources of the active workspace that lie inside another one (a clone in the main
   * folder, req-508), as absolute folders. Each is shown once, as its own root: the listings
   * and the watcher of the outer folder leave it out ({@link VaultScanRules}).
   * The notes folder also leaves out what other projects hold in it: they are not seen while they are not open.
   * Plain vaults (no workspace) leave out nothing, as before.
   */
  vaultsInside(root: string): string[] {
    const outer = path.resolve(root);
    const shown = (this.workspace?.visible ?? []).map((v) => v.id);
    const ofNotes = this.notesFolder() !== null && samePath(this.notesFolder()!.path, outer);
    const others = ofNotes ? (this.workspace?.registered ?? []).filter((w) => w.notes === undefined).flatMap((w) => w.sources.map((s) => s.vaultId)) : [];
    return [...new Set([...shown, ...others])]
      .map((id) => this.registry.find((r) => r.id === id)?.path)
      .filter((p): p is string => p !== undefined)
      .map((p) => path.resolve(p))
      .filter((p) => isInside(p, outer));
  }

  /**
   * Flat list of every `.md` file in the vault, vault-relative and
   * forward-slash separated. Feeds the tag index scan; dotfolders are
   * skipped, same as `listFiles`. `under` (a vault-relative folder, D-161)
   * walks that folder alone; a missing folder lists nothing. What git ignores is
   * in it: a search asks {@link searchableNotes}.
   */
  async listMarkdownFiles(vaultId?: string, under?: string): Promise<string[]> {
    const root = this.existingRootOf(vaultId);
    const start = under === undefined ? root : path.resolve(root, under);
    if (!samePath(start, root) && !isInside(start, root)) {
      throw new Error(`Not inside the folder: ${under}`);
    }
    try {
      return (await perfTrace.trace('vault', 'listing', () => listNotes({ root, start, others: this.vaultsInside(root) }))).paths;
    } catch (error) {
      if (start === root || (error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
      return [];
    }
  }

  /**
   * The notes the indexes and the note search cover: {@link listMarkdownFiles} without what git ignores
   * (ADR-0116), with the folders that could not be read. Rejects when the vault's own folder cannot be read.
   */
  async searchableNotes(vaultId?: string): Promise<SearchableNotes> {
    const root = this.existingRootOf(vaultId);
    return perfTrace.trace('vault', 'listing', () => listSearchableNotes({ root, others: this.vaultsInside(root) }));
  }

  /** Whether git would ignore a file at the place a rename is about to bring it to (ADR-0116). */
  async ignoreTest(folders: readonly string[], move: PlannedMove): Promise<(path: string) => boolean> {
    const after = { from: this.resolveInVault(move.fromRel, move.fromVaultId), toRoot: this.existingRootOf(move.toVaultId), toRel: move.toRel };
    const ignored = await GitIgnoredPaths.afterMove(after, folders);
    return (rel) => ignored.isIgnored(rel);
  }

  /** {@link searchableNotes} with each note's stamp, for an index round. */
  async searchableStats(vaultId: string): Promise<NoteListingGaps & { readonly notes: readonly StampedNote[] }> {
    const { paths, unread, ignoresSome, isIgnored } = await this.searchableNotes(vaultId);
    const stats = await this.stampsOf(this.existingRootOf(vaultId), paths);
    return { notes: stats.notes, unread: [...unread, ...stats.unread], ignoresSome, isIgnored };
  }

  /**
   * {@link listMarkdownFiles} with each note's size and modification time
   * (D-161: an index round re-reads only notes whose stamp changed). The
   * stats run {@link BACKGROUND_STAT_CONCURRENCY} at a time, so a round
   * leaves most of the file threads to what the user asks for.
   */
  async listMarkdownStats(vaultId?: string): Promise<readonly StampedNote[]> {
    const root = this.existingRootOf(vaultId);
    return (await this.stampsOf(root, await this.listMarkdownFiles(vaultId))).notes;
  }

  private async stampsOf(root: string, paths: readonly string[]): Promise<{ readonly notes: readonly StampedNote[]; readonly unread: readonly string[] }> {
    const found: (StampedNote | null)[] = new Array(paths.length).fill(null);
    const unread: string[] = [];
    let lost = false;
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < paths.length) {
        const index = next++;
        try {
          const stat = await fsp.stat(path.join(root, ...paths[index].split('/')));
          found[index] = { path: paths[index], mtimeMs: stat.mtimeMs, size: stat.size };
        } catch (error) {
          if (isGone(error)) {
            lost = true;
          } else {
            unread.push(paths[index]);
          }
        }
      }
    };
    await Promise.all(Array.from({ length: BACKGROUND_STAT_CONCURRENCY }, worker));
    if (lost) {
      await fsp.stat(root); // Notes gone because the vault is gone: no listing.
    }
    return { notes: found.filter((entry): entry is StampedNote => entry !== null), unread };
  }

  /** A note's text only — no stat, no title (D-161: the sweep has the stamp already). */
  async readNoteText(relativePath: string, vaultId?: string): Promise<string> {
    const file = this.resolveInVault(relativePath, vaultId);
    return perfTrace.trace('vault', 'read', () => fsp.readFile(file, 'utf-8'));
  }

  /**
   * req-540, D-199 (closed in req-817): where `relativePath` really lies once every link is followed,
   * relative to the vault's own real root — null when that lies outside it. The deny list and the gate of
   * Pia's access judge a link by its target with it. Rejects when the file does not exist.
   */
  async realPath(relativePath: string, vaultId: string): Promise<string | null> {
    return realWithin(this.rootOf(vaultId), this.resolveInVault(relativePath, vaultId));
  }

  /**
   * M-c (review round 3 of milestone 937): {@link realPath} of many paths — a listing's folders —
   * with the vault's root resolved once; a path that cannot be resolved stands as itself.
   */
  async realPaths(relativePaths: readonly string[], vaultId: string): Promise<(string | null)[]> {
    return realsWithin(this.rootOf(vaultId), relativePaths.map((rel) => ({ rel, abs: this.resolveInVault(rel, vaultId) })));
  }

  /**
   * One file's text. `singleLink` (D-337): the model's tools and attachments read only a file with one
   * name on disk -- a hard link's other name cannot be judged against the read deny list -- and reject with a
   * `LinkedFileRefusal` otherwise; the owner's own reads (his editor) take any file.
   */
  async readFile(relativePath: string, vaultId?: string, options: { readonly singleLink?: boolean } = {}): Promise<VaultFileContent> {
    const filePath = this.resolveInVault(relativePath, vaultId);
    const end = isPerfProbe(relativePath) ? () => undefined : perfTrace.span('vault', 'read');
    // The time first, then the text (D-161 review): a save landing between
    // them leaves a time older than the text -- a later save asks, a rename
    // reads again -- never new time over old text, which would let a later
    // save overwrite the newer one unasked (ADR-0060).
    let content: string;
    let modifiedMs: number;
    let otherEncoding = false;
    try {
      if (options.singleLink === true) {
        ({ text: content, mtimeMs: modifiedMs } = await readSingleLinkText(filePath));
      } else {
        modifiedMs = (await fsp.stat(filePath)).mtimeMs;
        const bytes = await fsp.readFile(filePath);
        content = bytes.toString('utf-8');
        otherEncoding = !isUtf8(bytes);
      }
    } finally {
      end();
    }
    const title = this.documentTitles?.(this.resolveVaultId(vaultId), relativePath, content) ?? null;
    return { content, modifiedMs, ...(title === null ? {} : { title }), ...(otherEncoding ? { otherEncoding: true as const } : {}) };
  }

  /** One file's bytes for the model's tools, null when it has more than `maxBytes`; like {@link readFile} with `singleLink`. */
  readBytes(relativePath: string, vaultId: string, maxBytes: number): Promise<Uint8Array | null> {
    return readSingleLinkBytes(this.resolveInVault(relativePath, vaultId), maxBytes);
  }

  /** Whether the file exists and is not UTF-8, so every text write of it is refused ({@link writeGuarded}). */
  async otherEncoding(relativePath: string, vaultId: string): Promise<boolean> {
    return assertUtf8File(this.resolveInVault(relativePath, vaultId)).then(() => false, isOtherEncoding);
  }

  /**
   * {@link readFile} for a note that may not exist yet (D-20: today's daily note):
   * absent is an answer, null, not a rejection -- Electron prints a stack trace to the
   * log for every rejected IPC handler. Everything else still rejects, also
   * a vault whose folder is not there (its drive is disconnected): then no
   * file is known to be gone.
   */
  async readFileIfPresent(relativePath: string, vaultId?: string): Promise<VaultFileContent | null> {
    try {
      return await this.readFile(relativePath, vaultId);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.assertFolderThere(vaultId);
        return null;
      }
      throw error;
    }
  }

  private assertFolderThere(vaultId?: string): void {
    const vault = this.registrationFor(vaultId);
    if (!fs.existsSync(vault.path)) {
      throw new Error(i18n.t('files.vault_not_there', { name: vault.name }));
    }
  }

  /**
   * A note's MRSF review sidecar as text (ADR-0113), or `null` when the
   * note has no comments. The sidecar is found beside the note.
   */
  async readReviewSidecar(notePath: string, vaultId?: string): Promise<string | null> {
    const file = this.resolveInVault(reviewSidecarPathFor(notePath), vaultId);
    return fsp.readFile(file, 'utf-8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        return null;
      }
      throw error;
    });
  }

  /**
   * Changes a note's review sidecar: `change` makes its new text from the one on disk while the note's save lock is
   * held, so no writer of any process drops what another one said. `null` removes the file (the last comment was
   * deleted), the same text writes nothing. The one way a sidecar is written.
   */
  async changeReviewSidecar(notePath: string, change: SidecarChange, vaultId?: string): Promise<void> {
    const resolvedVault = this.registrationFor(vaultId);
    const rel = reviewSidecarPathFor(notePath);
    this.assertMutable(resolvedVault.id, rel);
    // A drive that is not connected is no note that is gone.
    this.assertFolderThere(resolvedVault.id);
    const file = this.resolveInVault(rel, resolvedVault.id);
    const outcome = await this.comments.change(this.resolveInVault(notePath, resolvedVault.id), (text) => {
      const next = change(text);
      if (next === null && text !== null) {
        this.ownWrites?.recordStructural(resolvedVault.id, rel); // before the removal: its echo arrives right behind
      }
      return next;
    });
    if (outcome === 'written') {
      this.ownWrites?.recordWrite(resolvedVault.id, rel, (await fsp.stat(file)).mtimeMs);
    }
  }

  /**
   * Writes a text file. Before a note is overwritten, the version on disk
   * goes into the local history (ADR-0060) -- every writer passes through
   * here, so that is the one place that can promise "the previous text is
   * still somewhere". `origin` names the writer for the history list; a
   * `throttled` origin (the user's own saves) records at most one version
   * per few minutes.
   */
  async writeFile(
    relativePath: string,
    content: string,
    vaultId?: string,
    opts?: VaultWriteOptions,
  ): Promise<number> {
    const outcome = await this.writeGuarded(relativePath, content, vaultId, opts ?? {});
    if (outcome.kind === 'conflict' || (outcome.kind === 'exists' && opts?.mustBeNew === true) || (outcome.kind === 'gone' && opts?.mustExist === true)) {
      throw new NoteChangedError();
    }
    if (outcome.kind !== 'written') {
      throw new Error(`Not written: ${relativePath}`);
    }
    return outcome.mtimeMs;
  }

  /**
   * {@link writeFile} with ADR-0060's conflict check inside the write (its
   * later change, the save lock): under the note's cross-process lock -- the
   * one Drey Service takes for a phone's save -- a file whose mtime is not
   * `baseModifiedMs` is answered as a conflict and nothing is written;
   * otherwise the replaced text goes into the history and the file is
   * replaced atomically (folders made first, e.g. `daily/` on a draft's first
   * save). A lock that cannot be taken rejects with
   * `NoteLockUnavailableError`, a file that is not UTF-8 with
   * `OtherEncodingError` in the owner's words, nothing written.
   */
  async writeGuarded(relativePath: string, content: string, vaultId: string | undefined, opts: VaultWriteOptions): Promise<NoteWriteOutcome> {
    const resolvedVault = this.registrationFor(vaultId);
    this.assertMutable(resolvedVault.id, relativePath);
    const file = this.resolveInVault(relativePath, resolvedVault.id);
    const write = (): Promise<NoteWriteOutcome> => this.noteWriter.write({
      file,
      text: content,
      origin: opts.origin ?? 'app',
      throttled: opts.throttled === true,
      ...(NOTE_FILE.test(relativePath) ? { history: { vaultId: resolvedVault.id, relPath: relativePath } } : {}),
      ...(opts.baseModifiedMs !== undefined ? { baseMtime: opts.baseModifiedMs } : {}),
      ...(opts.mustExist === true ? { mustExist: true } : {}),
      ...(opts.mustBeNew === true ? { mustBeNew: true } : {}),
    });
    // The save of an open tab whose file vanished (it has a base time) brings the same note back, with its comments.
    const makes = opts.baseModifiedMs === undefined && opts.mustExist !== true;
    const outcome = await (makes ? this.making(resolvedVault.id, relativePath, write) : write()).catch(inOwnersWords);
    if (outcome.kind === 'written') {
      this.ownWrites?.recordWrite(resolvedVault.id, relativePath, outcome.mtimeMs);
    }
    return outcome;
  }

  /** How long one vault file is, in bytes; null when there is none. */
  async fileSize(relativePath: string, vaultId?: string): Promise<number | null> {
    return fsp.stat(this.resolveInVault(relativePath, this.registrationFor(vaultId).id)).then((stat) => (stat.isFile() ? stat.size : null), () => null);
  }

  /** The raw bytes of one vault file (milestone 64: a `.drawio.png` diagram). */
  async readBinaryFile(relativePath: string, vaultId?: string): Promise<Uint8Array> {
    const resolvedVault = this.registrationFor(vaultId);
    return fsp.readFile(this.resolveInVault(relativePath, resolvedVault.id));
  }

  /**
   * Overwrites (or creates) one binary file at an exact vault-relative
   * path (milestone 64: a `.drawio.png` diagram saved in place). Unlike
   * `saveAsset` the caller names the file. No history -- that is for notes.
   * With `replaces` the file must still hold those bytes, else it rejects with `NoteChangedError`.
   */
  async writeBinaryFile(relativePath: string, bytes: Uint8Array, vaultId?: string, opts: BinaryWriteOptions = {}): Promise<number> {
    const resolvedVault = this.registrationFor(vaultId);
    this.assertMutable(resolvedVault.id, relativePath);
    const filePath = this.resolveInVault(relativePath, resolvedVault.id);
    await fsp.mkdir(path.dirname(filePath), { recursive: true });
    const { replaces } = opts;
    if (replaces === undefined) {
      await this.making(resolvedVault.id, relativePath, () => atomicWriteFile(filePath, bytes));
    } else if (!(await this.noteWriter.whileHolding(filePath, replaces, () => atomicWriteFile(filePath, bytes)))) {
      throw new NoteChangedError();
    }
    const stat = await fsp.stat(filePath);
    this.ownWrites?.recordWrite(resolvedVault.id, relativePath, stat.mtimeMs);
    return stat.mtimeMs;
  }

  /** Writes a binary file that is not there yet, its folders with it; false: something stands at that path. */
  async createBinaryFile(relativePath: string, bytes: Uint8Array, vaultId?: string): Promise<boolean> {
    const { id } = this.registrationFor(vaultId);
    this.assertMutable(id, relativePath);
    const filePath = this.resolveInVault(relativePath, id);
    await fsp.mkdir(path.dirname(filePath), { recursive: true });
    if (!(await this.making(id, relativePath, () => writeNewFile(filePath, bytes)))) {
      return false;
    }
    this.ownWrites?.recordWrite(id, relativePath, (await fsp.stat(filePath)).mtimeMs);
    return true;
  }

  /**
   * Writes a binary asset (a pasted / dropped image) into an `attachments/`
   * folder beside the note that will reference it, and returns the path to
   * put in the `![](...)` -- relative to that note's own folder, so
   * `resolveVaultImageUrl` (renderer) resolves it straight back to a
   * `drey-asset://` URL.
   *
   * `noteRelPath` is the vault-relative path of the open document; when it
   * has no folder part (a bare name, or an unsaved scratch tab) the vault
   * root's `attachments/` is used. The file name is
   * `<timestamp>-<6 hex of sha256>.<ext>` (`shared/asset-name.ts`); a name
   * collision gets a `-2`, `-3`, ... suffix rather than overwriting.
   *
   * `preferredName` switches to name-preserving storage: the
   * base name is the sanitized source name instead of the timestamp+hash
   * form -- PDFs stay recognisable documents in the vault folder. The
   * collision suffixing works the same.
   */
  async saveAsset(
    bytes: Uint8Array,
    ext: string,
    noteRelPath: string,
    vaultId?: string,
    preferredName?: string,
  ): Promise<string> {
    const resolvedVault = this.registrationFor(vaultId);
    const baseName = preferredName
      ? sanitizedAssetFileName(preferredName, ext)
      : assetFileName({ date: new Date(), hashHex: crypto.createHash('sha256').update(bytes).digest('hex'), ext });

    const noteDir =
      noteRelPath.includes('/') ? noteRelPath.slice(0, noteRelPath.lastIndexOf('/')) : '';
    const dirRelToVault = noteDir ? `${noteDir}/${ATTACHMENTS_DIR}` : ATTACHMENTS_DIR;
    this.assertMutable(resolvedVault.id, `${dirRelToVault}/${baseName}`);
    const absDir = this.resolveInVault(dirRelToVault, resolvedVault.id);
    await fsp.mkdir(absDir, { recursive: true });

    // Of `.drawio.svg` both parts are the extension.
    const dot = baseName.length - ext.replace(/^\.+/, '').length - 1;
    let name = baseName;
    for (let i = 2; !(await writeNewFile(path.join(absDir, name), bytes)); i++) {
      name = `${baseName.slice(0, dot)}-${i}${baseName.slice(dot)}`;
    }
    // Record the attachments folder: its own `addDir` echo (first paste
    // ever) and every file event under it both match it -- the file via
    // the ledger's directory-prefix rule.
    this.ownWrites?.recordStructural(resolvedVault.id, dirRelToVault);
    return `${ATTACHMENTS_DIR}/${name}`;
  }

  /** Takes back what {@link saveAsset} just wrote, when the note that was to name it could not be written. */
  async dropAsset(stored: string, noteRelPath: string, vaultId?: string): Promise<void> {
    const file = this.resolveAssetPath(`${noteRelPath.slice(0, noteRelPath.lastIndexOf('/') + 1)}${stored}`, vaultId);
    if (file !== null) {
      await fsp.rm(file, { force: true }).catch(() => undefined);
    }
  }

  /**
   * Downloads a web image and stores it with {@link saveAsset}.
   * `fetch` runs here in the main process (the renderer has no Node and
   * cross-origin hosts have no permissive CORS). Guarded: http(s) only,
   * redirects followed but the final URL's protocol re-checked, a 15 s
   * timeout, a 25 MB cap (Content-Length pre-check + the read length), and
   * an `image/*` content-type or a recognised image extension on the final
   * URL. Addresses in the private network are not blocked: the URL comes from
   * the user's own drag in a local single-user app.
   * Rejects with a short user-facing message.
   */
  async saveAssetFromUrl(url: string, noteRelPath: string, vaultId?: string): Promise<string> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('That is not a valid URL.');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only http(s) image links can be downloaded.');
    }

    let response: Response;
    try {
      response = await fetch(parsed, {
        redirect: 'follow',
        signal: AbortSignal.timeout(15_000),
        headers: { accept: 'image/*' },
      });
    } catch (error) {
      throw new Error(
        (error as Error)?.name === 'TimeoutError'
          ? 'Downloading the image timed out.'
          : `Could not download the image: ${(error as Error).message}`,
      );
    }

    const finalProtocol = new URL(response.url).protocol;
    if (finalProtocol !== 'http:' && finalProtocol !== 'https:') {
      throw new Error('The image link redirected somewhere unsafe.');
    }
    if (!response.ok) {
      throw new Error(`Could not download the image (HTTP ${response.status}).`);
    }

    const contentType = (response.headers.get('content-type') ?? '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    // A server that explicitly says "not an image" is believed; only fall
    // back to the URL extension for a missing / generic type.
    if (contentType && !contentType.startsWith('image/') && contentType !== 'application/octet-stream') {
      throw new Error('That link is not an image.');
    }
    const ext = imageExtension(contentType) ?? imageExtension(new URL(response.url).pathname);
    if (!ext) {
      throw new Error('That link is not an image.');
    }

    const bytes = await cappedBody(response, MAX_ASSET_BYTES);
    if (bytes === null) {
      throw new Error('That image is too large (over 25 MB).');
    }

    return this.saveAsset(bytes, ext, noteRelPath, vaultId);
  }

  /**
   * Creates an empty file at `relativePath`, making any missing parent
   * folders on the way (e.g. the user creates `notes/ideas.md` under a
   * folder that only exists in the tree conceptually). The `wx` flag makes
   * the write itself fail if something raced in between the check and now,
   * so "already exists" is always reported rather than silently
   * overwriting a note.
   */
  async createFile(relativePath: string, vaultId?: string): Promise<string> {
    const resolvedVault = this.registrationFor(vaultId);
    this.assertMutable(resolvedVault.id, relativePath);
    const filePath = this.resolveInVault(relativePath, resolvedVault.id);
    if (fs.existsSync(filePath)) {
      throw new Error(`Already exists: ${relativePath}`);
    }
    await fsp.mkdir(path.dirname(filePath), { recursive: true });
    await this.making(resolvedVault.id, relativePath, () => fsp.writeFile(filePath, '', { encoding: 'utf-8', flag: 'wx' }));
    this.ownWrites?.recordStructural(resolvedVault.id, relativePath);
    return this.toRelative(filePath, resolvedVault.id);
  }

  /** Creates a directory at `relativePath`; rejects if anything is there. */
  async createDirectory(relativePath: string, vaultId?: string): Promise<string> {
    const resolvedVault = this.registrationFor(vaultId);
    this.assertMutable(resolvedVault.id, relativePath);
    const dirPath = this.resolveInVault(relativePath, resolvedVault.id);
    if (fs.existsSync(dirPath)) {
      throw new Error(`Already exists: ${relativePath}`);
    }
    await fsp.mkdir(dirPath, { recursive: true });
    this.ownWrites?.recordStructural(resolvedVault.id, relativePath);
    return this.toRelative(dirPath, resolvedVault.id);
  }

  /**
   * Removes the folder at `relativePath` when it is empty -- the tidy-up
   * after an attachment travelled with its note (milestone 59) and left
   * its `attachments/` folder behind with nothing in it. A non-empty or
   * missing folder, and the vault root, are left alone; so is a folder the
   * write guards refuse (a read-only source, an owned path) -- a tidy-up
   * never fails the step it follows.
   */
  async removeDirIfEmpty(relativePath: string, vaultId?: string): Promise<void> {
    if (relativePath === '') {
      return;
    }
    const resolvedVault = this.registrationFor(vaultId);
    try {
      this.assertMutable(resolvedVault.id, relativePath);
    } catch {
      return;
    }
    const dirPath = this.resolveInVault(relativePath, resolvedVault.id);
    try {
      if ((await fsp.readdir(dirPath)).length === 0) {
        this.ownWrites?.recordStructural(resolvedVault.id, relativePath);
        await fsp.rmdir(dirPath);
      }
    } catch {
      // Gone already, or not a folder -- nothing to tidy.
    }
  }

  /**
   * Deletes a file or folder -- by default to the OS recycle bin
   * (milestone 52), permanently for `{ trash: false }` (move-semantics
   * callers) and on volumes without a bin. `resolveInVault` is the path
   * guard; the vault root itself is refused. A `.md` note's assistant
   * sidecar (`.{name}.chat.json`) goes with it, mirroring the note's
   * disposition. `force` treats a missing target as success -- the tree
   * the renderer showed can be a step stale -- but not a missing vault
   * folder: its files are only out of reach.
   */
  async deleteEntry(
    relativePath: string,
    vaultId?: string,
    opts?: DeleteMode,
  ): Promise<{ trashed: boolean }> {
    const resolvedVault = this.registrationFor(vaultId);
    this.assertMutable(resolvedVault.id, relativePath, 'entry');
    const target = this.resolveInVault(relativePath, resolvedVault.id);
    if (target === path.resolve(resolvedVault.path)) {
      throw new Error('The added folder itself cannot be deleted.');
    }
    this.assertHoldsNoReadOnly(target);
    this.assertFolderThere(resolvedVault.id);
    const folder = fs.existsSync(target) && fs.statSync(target).isDirectory();
    // Before the removal: the watcher's unlink echoes arrive right behind
    // it, and the record covers the children via the prefix rule.
    this.ownWrites?.recordStructural(resolvedVault.id, relativePath);
    const removal = await removeEntryFromDisk(target, opts, {
      trashItem: (p) => shell.trashItem(p),
      rm: (p) => fsp.rm(p, { recursive: true, force: true }),
    });
    if (removal !== 'kept') {
      await this.follow({ vaultId: resolvedVault.id, path: relativePath }, null);
    }
    if (removal !== 'kept' && !folder && !isCommentFile(relativePath)) {
      await this.removeCompanions({ vaultId: resolvedVault.id, path: relativePath }, target, removal === 'trashed');
    }
    return { trashed: removal === 'trashed' };
  }

  /** Keeps a file as it is now before another program replaces it (`ctx.vault.keepVersion`); false when it could not be kept. */
  async keepVersion(relativePath: string, vaultId: string): Promise<boolean> {
    this.assertMutable(vaultId, relativePath);
    this.assertFolderThere(vaultId);
    const file = this.resolveInVault(relativePath, vaultId);
    this.ownWrites?.recordStructural(vaultId, relativePath);
    return keepVersionOf(file, {
      keepText: async (content) => (await this.history?.keep({ vaultId, relPath: relativePath, content, origin: 'discarded' })) ?? false,
      trashItem: (p) => shell.trashItem(p),
    }, this.resolveInVault('', vaultId));
  }

  /** What belonged to a deleted file goes the way it went: the comments, and a note's assistant thread. The deletion stands either way. */
  private async removeCompanions(at: { vaultId: string; path: string }, file: string, trash: boolean): Promise<void> {
    const remove = async (companion: string): Promise<void> => {
      await removeEntryFromDisk(companion, { trash }, { trashItem: (p) => shell.trashItem(p), rm: (p) => retryWhileHeld(() => fsp.rm(p, { force: true })) });
    };
    if (!(await this.comments.forget(file, remove))) {
      this.commentsLeft({ kind: 'not_removed', ...at, commentFile: reviewSidecarPathFor(at.path) });
    }
    const chat = at.path.toLowerCase().endsWith('.md') ? this.resolveInVault(sidecarPathFor(at.path), at.vaultId) : null;
    if (chat !== null && fs.existsSync(chat)) {
      await remove(chat).catch(() => undefined);
    }
  }

  /**
   * Renames / moves a file or folder. Both ends go through
   * `resolveInVault`; a vault root is refused, a missing source and an
   * occupied target both throw. Within one vault this is an `fsp.rename`;
   * ACROSS vaults (ADR-0051) it is a copy + delete, so it also works
   * between drives -- a `.md` note's assistant sidecar and any file's
   * comment file come along (`CommentFiles`), and a failed copy cleans up after itself. A target occupied only by the
   * source itself -- the case-only rename on a case-insensitive
   * filesystem (D-74) -- is no conflict: it goes through a staging name.
   * An entry the OS reports in use (D-172) throws a
   * {@link VaultEntryInUseError} with nothing changed; a folder is moved
   * with the watcher's holds released.
   * Resolves to the new vault-relative path inside the TARGET vault.
   */
  async renameEntry(fromRel: string, toRel: string, fromVaultId?: string, toVaultId?: string): Promise<string> {
    const fromVault = this.registrationFor(fromVaultId);
    const toVault = toVaultId ? this.registrationFor(toVaultId) : fromVault;
    this.assertMutable(fromVault.id, fromRel, 'entry');
    this.assertMutable(toVault.id, toRel);
    const from = this.resolveInVault(fromRel, fromVault.id);
    const to = this.resolveInVault(toRel, toVault.id);
    if (from === path.resolve(fromVault.path)) {
      throw new Error('The added folder itself cannot be renamed here.');
    }
    if (from === to) {
      return this.toRelative(to, toVault.id);
    }
    if (!fs.existsSync(from)) {
      throw new Error(`Not found: ${fromRel}`);
    }
    const caseOnlySelf = fromVault.id === toVault.id && isSameEntryAs(from, to);
    if (!caseOnlySelf && isTaken(to)) {
      throw new Error(`Already exists: ${toRel}`);
    }
    const folder = fs.statSync(from).isDirectory();
    if (fromVault.id !== toVault.id) {
      this.assertHoldsNoReadOnly(from);
    }

    if (fromVault.id === toVault.id) {
      // A folder must not land inside itself or its own subtree (the OS
      // rename would fail with something cryptic; copyEntry has the same
      // guard). Prefix + separator, so `a/b` -> `a/bc` stays legal.
      // `work` -> `Work/a` is one too, unless the disk holds both folders.
      const above = to.slice(0, from.length);
      if (to[from.length] === path.sep && (above === from || isSameEntryAs(from, above))) {
        throw new Error('Cannot move a folder into itself.');
      }
      // Both ends: the source's unlink echo and the target's add echo.
      this.ownWrites?.recordStructural(fromVault.id, fromRel);
      this.ownWrites?.recordStructural(toVault.id, toRel);
      const via = caseOnlySelf ? caseStagingOf(from) : undefined;
      await this.withComments({ rel: fromRel, vaultId: fromVault.id }, { from, to, toRel }, folder, () =>
        this.withMarks({ from, to, folder, ...(via === undefined ? {} : { via }) }, () => this.moveOnDisk(from, to, fromVault.id, { folder, via })),
      );
      await this.carryChat({ rel: fromRel, vaultId: fromVault.id }, { rel: toRel, vaultId: toVault.id });
      await this.history?.rename(fromVault.id, fromRel, toVault.id, toRel);
      await this.follow({ vaultId: fromVault.id, path: fromRel }, { vaultId: toVault.id, path: toRel });
      return this.toRelative(to, toVault.id);
    }

    // Cross-vault move: copy + delete (EXDEV-safe). The ledger records the
    // structural op in BOTH vaults; the handlers announce an all-vaults
    // refresh afterwards so both sides' indexes rebuild. The source first
    // moves to a hidden staging name beside itself: an entry in use fails
    // there, before anything was copied (D-172), and the delete at the end
    // no longer races the watcher, which skips dot entries.
    this.ownWrites?.recordStructural(fromVault.id, fromRel);
    this.ownWrites?.recordStructural(toVault.id, toRel);
    const staging = movingNameOf(from);
    // What is left of the source keeps its mark when it cannot be removed.
    await this.withComments({ rel: fromRel, vaultId: fromVault.id }, { from, to, toRel }, folder, () =>
      this.withMarks({ from, to, via: staging, folder }, () =>
        whileStaged(staging, async () => {
          await this.moveOnDisk(from, staging, fromVault.id, { folder });
          await moveStaged(from, staging, to);
        }),
      ),
    );
    await this.carryChat({ rel: fromRel, vaultId: fromVault.id }, { rel: toRel, vaultId: toVault.id });
    await this.history?.rename(fromVault.id, fromRel, toVault.id, toRel);
    await this.follow({ vaultId: fromVault.id, path: fromRel }, { vaultId: toVault.id, path: toRel });
    return this.toRelative(to, toVault.id);
  }

  /** What Drey keeps about a file outside the vault follows its moves and goes with it. */
  setFollower(follower: EntryFollower): void {
    this.follower = follower;
  }

  /** `to` null: it was deleted, or is a new entry that shares only the name with an earlier one. The move or the deletion stands whatever becomes of it. */
  private async follow(from: VaultEntryAt, to: VaultEntryAt | null): Promise<void> {
    await (to === null ? this.follower?.gone(from) : this.follower?.moved(from, to))?.catch((error: unknown) => console.warn('[vault]', error));
  }

  /** Hears of comments that are not where their file is ({@link CommentsLeftEvent}): the owner is told. */
  setCommentsLeft(listener: (left: CommentsLeftEvent) => void): void {
    this.commentsLeft = listener;
  }

  /** `move` with the comments of the file it moves, or of the files in the folder; the move stands whatever becomes of them. */
  private async withComments(source: { rel: string; vaultId: string }, trip: CommentTrip, folder: boolean, move: () => Promise<void>): Promise<void> {
    if (folder || isCommentFile(source.rel) || isCommentFile(trip.toRel)) {
      await move();
      await (folder ? retargetUnder(this.comments, trip.to, trip.toRel) : undefined);
      return;
    }
    const fate = await this.comments.carry(trip, async () => {
      // The wait for the locks may have been long enough for a file to appear under the new name.
      if (!isSameEntryAs(trip.from, trip.to) && isTaken(trip.to)) {
        throw new Error(`Already exists: ${trip.toRel}`);
      }
      await move();
    });
    if (fate !== 'done') {
      this.commentsLeft({ kind: fate, vaultId: source.vaultId, path: trip.toRel, commentFile: reviewSidecarPathFor(source.rel) });
    }
  }

  /** `make` writes the file at `relativePath`, a new one without the comments of an earlier file of its name. */
  private async making<T>(vaultId: string, relativePath: string, make: () => Promise<T>): Promise<T> {
    const held = (): void => this.commentsLeft({ kind: 'not_set_aside', vaultId, path: relativePath, commentFile: reviewSidecarPathFor(relativePath) });
    const file = this.resolveInVault(relativePath, vaultId);
    const isNew = !fs.existsSync(file);
    const made = await this.comments.creating(file, make, held);
    if (isNew) {
      // The earlier note of this name may have been deleted outside Drey, where nobody heard of it.
      await this.follow({ vaultId, path: relativePath }, null);
    }
    return made;
  }

  /** The comments of a copied file, or of the files in a copied folder. */
  private async copyComments(source: { rel: string; vaultId: string }, trip: CommentTrip, folder: boolean): Promise<void> {
    if (folder) {
      await retargetUnder(this.comments, trip.to, trip.toRel);
    } else if (!isCommentFile(source.rel)) {
      const tell = (): void => this.commentsLeft({ kind: 'not_copied', vaultId: source.vaultId, path: trip.toRel, commentFile: reviewSidecarPathFor(source.rel) });
      await this.comments.copy(trip).catch(tell);
    }
  }

  /** A moved note's assistant thread moves with it, unless one lies under the new name. Best effort. */
  private async carryChat(source: { rel: string; vaultId: string }, target: { rel: string; vaultId: string }): Promise<void> {
    if (!source.rel.toLowerCase().endsWith('.md') || !target.rel.toLowerCase().endsWith('.md')) {
      return;
    }
    const from = this.resolveInVault(sidecarPathFor(source.rel), source.vaultId);
    const to = this.resolveInVault(sidecarPathFor(target.rel), target.vaultId);
    if (!fs.existsSync(from)) {
      return;
    }
    // A case-only note rename finds its own sidecar at the new name.
    if (isSameEntryAs(from, to)) {
      await renameCaseOnly(from, to).catch(() => undefined);
    } else if (!fs.existsSync(to)) {
      await fsp.cp(from, to, { force: false }).then(() => fsp.rm(from, { force: true })).catch(() => undefined);
    }
  }

  /** `change` on disk with the folder's marks: written for its new name before, the old ones dropped after, taken back when it fails. */
  private async withMarks(step: FolderStep, change: () => Promise<void>): Promise<void> {
    const marks = this.marks?.follow(step);
    try {
      await change();
    } catch (error) {
      marks?.undone();
      throw error;
    }
    marks?.done();
  }

  /**
   * The one OS rename of {@link renameEntry} (D-172): the target's missing
   * parent folders are made (and removed again on failure), a folder moves
   * with the vault's holds released, the transient codes are retried, and
   * an entry still in use becomes a {@link VaultEntryInUseError}.
   */
  private async moveOnDisk(
    from: string,
    to: string,
    vaultId: string,
    opts: { folder: boolean; via?: string | undefined },
  ): Promise<void> {
    const move = (): Promise<void> => (opts.via !== undefined ? renameCaseOnly(from, to, opts.via) : renameWithRetry(from, to));
    try {
      await putInFolder(to, () => (opts.folder && this.holds ? this.holds.releaseWhile(vaultId, move, from) : move()));
    } catch (error) {
      throw isEntryInUseError(error) ? new VaultEntryInUseError(opts.folder ? 'folder' : 'file', error) : error;
    }
  }

  /**
   * Copies a file or folder (recursively) into `destDirRel` (`''` = vault
   * root). The copy keeps the source's name, or gets a `" copy"` / `" copy
   * N"` suffix when that name is already taken in the destination. Copying
   * a folder into itself or its own subtree is refused. A `.md` note's
   * assistant sidecar and a file's comment file are copied alongside it. Source and destination vault
   * may differ (a cross-vault copy, ADR-0051).
   */
  async copyEntry(srcRel: string, destDirRel: string, srcVaultId?: string, destVaultId?: string): Promise<string> {
    const srcVault = this.registrationFor(srcVaultId);
    const destVault = destVaultId ? this.registrationFor(destVaultId) : srcVault;
    this.assertMutable(destVault.id, destDirRel);
    const src = this.resolveInVault(srcRel, srcVault.id);
    if (!fs.existsSync(src)) {
      throw new Error(`Not found: ${srcRel}`);
    }
    const destDir = destDirRel
      ? this.resolveInVault(destDirRel, destVault.id)
      : this.resolveInVault('.', destVault.id);
    if (srcVault.id === destVault.id && ((destDir === src && fs.statSync(src).isDirectory()) || destDir.startsWith(src + path.sep))) {
      throw new Error('Cannot copy a folder into itself.');
    }
    // A shared attachment follows its note into a vault that has no such folder yet.
    const createdDir = await fsp.mkdir(destDir, { recursive: true }).catch(() => undefined);
    if (!fs.existsSync(destDir) || !fs.statSync(destDir).isDirectory()) {
      throw new Error(`Not a folder: ${destDirRel || '(the folder itself)'}`);
    }

    const baseName = path.basename(src);
    const siblings = await fsp.readdir(destDir);
    const targetName = siblings.includes(baseName)
      ? uniqueCopyName(baseName, siblings)
      : baseName;
    const dest = path.join(destDir, targetName);

    const folder = fs.statSync(src).isDirectory();
    await this.withMarks({ from: src, to: dest, folder, copy: true }, () => copyWhole(src, dest)).catch(async (error: unknown) => {
      await removeMadeFolders(destDir, createdDir);
      throw error;
    });

    if (srcRel.toLowerCase().endsWith('.md')) {
      const chat = this.resolveInVault(sidecarPathFor(srcRel), srcVault.id);
      if (fs.existsSync(chat)) {
        await fsp.cp(chat, path.join(destDir, sidecarPathFor(targetName)), { force: false }).catch(() => undefined);
      }
    }
    await this.copyComments({ rel: srcRel, vaultId: srcVault.id }, { from: src, to: dest, toRel: this.toRelative(dest, destVault.id) }, folder);
    const copied = this.toRelative(dest, destVault.id);
    this.ownWrites?.recordStructural(destVault.id, copied);
    await this.follow({ vaultId: destVault.id, path: copied }, null);
    return copied;
  }

  /** Copies an entry next to itself, always with a `" copy"` suffix. */
  async duplicateEntry(srcRel: string, vaultId?: string): Promise<string> {
    const parent = srcRel.includes('/') ? srcRel.slice(0, srcRel.lastIndexOf('/')) : '';
    return this.copyEntry(srcRel, parent, vaultId, vaultId);
  }

  /**
   * Resolves a vault-relative asset path (e.g. an image referenced from a
   * note) to an absolute path, or `null` when the vault is unknown or the
   * path would escape it. Used by the `drey-asset://` protocol handler --
   * same guard as `resolveInVault`, but a bad path is "not found", not an
   * error to surface.
   */
  resolveAssetPath(relativePath: string, vaultId?: string): string | null {
    try {
      return this.resolveInVault(relativePath, vaultId);
    } catch {
      return null;
    }
  }

  /**
   * The absolute path of an entry the Files panel shows and lets the user
   * copy (req-765, the system clipboard): a registered vault, inside its
   * root and not the root itself, no dot segment, not a reserved root
   * folder (the tree's own scan rules), present on disk.
   */
  resolveCopyableEntry(relativePath: string, vaultId: string): CopyableEntry {
    if (!this.registry.some((v) => v.id === vaultId)) {
      return { kind: 'refused', reason: 'unknown-vault' };
    }
    let absolutePath: string;
    try {
      absolutePath = this.resolveInVault(relativePath, vaultId);
    } catch {
      return { kind: 'refused', reason: 'outside' };
    }
    const segments = this.toRelative(absolutePath, vaultId).split('/').filter((s) => s !== '');
    if (segments.length === 0) {
      return { kind: 'refused', reason: 'outside' };
    }
    if (segments.some((s) => s.startsWith('.')) || isReservedRootName(segments[0])) {
      return { kind: 'refused', reason: 'hidden' };
    }
    return fs.existsSync(absolutePath) ? { kind: 'ok', absolutePath } : { kind: 'refused', reason: 'missing' };
  }

  /**
   * The registration for an explicit `vaultId`, or the active one when
   * omitted -- the single funnel every default-to-active operation goes
   * through, so daily notes, drafts and chats keep their active-vault
   * behavior by construction.
   */
  private registrationFor(vaultId?: string): VaultRegistration {
    if (vaultId !== undefined) {
      const known = this.registry.find((v) => v.id === vaultId) ?? this.knownMeanwhile(vaultId);
      if (!known) {
        throw new Error(`Unknown folder: ${vaultId}`);
      }
      return known;
    }
    if (this.activeVaultId === null) {
      throw new Error('No workspace is open.');
    }
    return this.registrationFor(this.activeVaultId);
  }

  /** The folder's registration of today for an id from before the list could be read again. No model reads by such an id: no workspace names it. */
  private knownMeanwhile(vaultId: string): VaultRegistration | undefined {
    const then = this.meanwhile.find((v) => v.id === vaultId);
    return then === undefined ? undefined : (this.registry.find((v) => path.resolve(v.path).toLowerCase() === path.resolve(then.path).toLowerCase()) ?? then);
  }

  /** Registration path by id; `''` for an unknown id (`revealVaultFolder` guard). */
  private pathOf(vaultId: string): string {
    return this.registry.find((v) => v.id === vaultId)?.path ?? '';
  }

  /** Root folder for an op; throws the historical errors for a missing folder. */
  private existingRootOf(vaultId?: string): string {
    const vault = this.registrationFor(vaultId);
    if (!fs.existsSync(vault.path)) {
      throw new Error(`Folder no longer exists: ${vault.path}`);
    }
    return vault.path;
  }

  /** Like `existingRootOf` but only demands a resolvable registration. */
  private rootOf(vaultId?: string): string {
    return this.registrationFor(vaultId).path;
  }

  /** Absolute path back to a forward-slash path relative to `vaultId`'s root. */
  private toRelative(absPath: string, vaultId: string): string {
    return path.relative(path.resolve(this.pathOf(vaultId)), absPath).split(path.sep).join('/');
  }

  /**
   * Turns a vault-relative path from the renderer into an absolute path
   * inside `vaultId`'s root (the active vault when omitted), and refuses
   * anything that would escape the root (`..`, absolute input,
   * symlink-free string check -- same defense-in-depth idea as the
   * `app://` protocol handler in app-protocols.ts). The renderer only ever sends
   * paths it got from `listFiles`, but read/write are a public IPC
   * surface, so the guard lives here rather than being assumed.
   */
  private resolveInVault(relativePath: string, vaultId?: string): string {
    const root = path.resolve(this.registrationFor(vaultId).path);
    const resolved = path.resolve(root, relativePath);
    if (resolved !== root && !resolved.startsWith(root + path.sep)) {
      throw new Error(`Path is outside the folder: ${relativePath}`);
    }
    return resolved;
  }
}

/**
 * Spawns one detached terminal candidate and resolves once it is clear
 * whether the process actually came up ('spawn') or failed ('error', e.g.
 * ENOENT for a not-installed terminal). The 'error' listener is what turns
 * a failed spawn into a `false` -- without it the event would surface as
 * an unhandled error in main and the caller would never learn.
 */
function launchTerminal(cmd: string, args: string[], cwd?: string): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    try {
      const child = spawn(cmd, args, { detached: true, stdio: 'ignore', cwd, env: userEnvironment() });
      child.once('error', () => resolve(false));
      child.once('spawn', () => resolve(true));
      child.unref();
    } catch {
      resolve(false);
    }
  });
}

/** Same directory, slash-insensitive on win32 (the scan root compare). */
function samePath(a: string, b: string): boolean {
  const key = (p: string): string => {
    const resolved = path.resolve(p).replaceAll('\\', '/');
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return key(a) === key(b);
}

/** Whether `inner` lies below `outer` (slash- and, on win32, case-insensitive). */
function isInside(inner: string, outer: string): boolean {
  const key = (p: string): string => {
    const resolved = path.resolve(p).replaceAll('\\', '/').replace(/\/+$/, '');
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return key(inner).startsWith(`${key(outer)}/`);
}

/** How many stats an index round's listing runs at once (D-161): two of libuv's four file threads. */
const BACKGROUND_STAT_CONCURRENCY = 2;

/** Main-folder vault id → its normalized chats folder, for every workspace that names one. */
function chatsByVault(registered: readonly RuledWorkspace[]): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  for (const workspace of registered) {
    const main = workspace.sources.find((source) => source.kind === 'main');
    if (main !== undefined && main.vaultId !== '' && workspace.chats !== undefined) {
      map.set(main.vaultId, normalizeChatsDir(workspace.chats));
    }
  }
  return map;
}
