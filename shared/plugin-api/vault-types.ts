/** The vaults and their files, as both parts of a plugin and the window get them. */
import type { VaultSourceKind } from './workspace-types';

/**
 * One registered vault (ADR-0051). `id` is minted once at registration and
 * never changes -- it survives folder renames/moves because it lives in
 * the registry (`<userData>/vault-config.json`), not on disk -- and is the
 * vault identity carried through IPC payloads, open-tab keys and asset
 * URLs. `name` is the user-editable display name (defaults to the folder
 * basename; duplicates allowed). `path` is the absolute OS path of the
 * vault root.
 */
export interface VaultRegistration {
  readonly id: string;
  readonly name: string;
  readonly path: string;
}

/**
 * A `VaultRegistration` plus its live status, as `listVaults()` reports it
 * to the Files panel: `exists` is false for a registration whose folder
 * has disappeared (moved drive, OneDrive not mounted -- the registration
 * stays and the row greys out), `active` marks the one vault that new
 * content (daily notes, capture, chats) targets by default.
 */
export interface VaultStatus extends VaultRegistration {
  readonly exists: boolean;
  readonly active: boolean;
  /**
   * In a workspace (ADR-0116): what this folder is to the active workspace —
   * its main folder, a repository, or a read-only reference folder. Absent
   * before the vaults are turned into workspaces.
   */
  readonly kind?: VaultSourceKind;
  /**
   * Where this vault's chat notes live (req-599): the workspace's `chats:`
   * for its main folder, else `chats`. Vault-relative, `/`-separated,
   * normalized; what `isChatNotePath` / `isAutoSavePath` take.
   */
  readonly chatsDir?: string;
  /** SDK 1.223: the notes folder, which stands beside whichever project is open. It may be a folder of that project too. */
  readonly notes?: true;
  /** SDK 1.223: only of the notes folder: its folder for daily notes. */
  readonly dailyDir?: string;
  /** SDK 1.227: only of the notes folder: its folder for templates. */
  readonly templatesDir?: string;
}

/**
 * One entry in a vault's file tree, as returned by `listVaultFiles()`.
 * `relativePath` is relative to the vault root and always forward-slash
 * separated (even on Windows), so the renderer never has to know the
 * host's path separator convention.
 */
export interface VaultFileEntry {
  name: string;
  relativePath: string;
  type: 'file' | 'directory';
  /** Present (possibly empty) for directories only. */
  children?: VaultFileEntry[];
  /**
   * Milestone 937 (M-c): the entry is a link (a symlink or a junction) — a listing resolves it
   * itself; every other entry is placed by its folder. Drey main's own listing never holds one (it lists no link).
   */
  link?: true;
  /** Git ignores the entry and with it all it holds, so no index, search or link completion has it. Its contents are not marked. */
  ignored?: true;
  /** A folder that could not be read: `children` is empty because of that. */
  unreadable?: true;
}
