/**
 * The ports of the repository tools (req-611): the tools are pure logic over these; the main
 * process hands the adapter (`electron/repo-tools/`: the installed git, the file system). Nothing
 * here writes — a port that could would be a mistake.
 */
import type { DenyList } from '../../packages/workspace/src/deny/deny-list';
import type { VaultRight } from '../vault-tools';

/** One repository of the open workspace, resolved on this device. */
export interface RepoRef {
  /** Its name in the workspace (`.drey/workspace.md`). */
  readonly name: string;
  /** The id of the vault it is, as every source of a workspace is one. */
  readonly vaultId?: string;
  /** The absolute folder of its working tree, forward slashes. */
  readonly root: string;
  /** The workspace's deny list (req-676): the built-in patterns plus its `deny:`; absent = the built-in list alone. */
  readonly deny?: DenyList;
  /** The read point's right on this source as the call's reader reads it (its name as the key in `pia:`); absent = not gated. */
  readonly access?: VaultRight;
  /** The repository, or a folder in it, is on the *Private* list: a call let through on it binds the conversation. */
  readonly private?: true;
  /** The marks of its folders with text from others (`VaultAccess.foreign`); absent = none. */
  readonly foreign?: VaultRight;
}

/** What one git run gave back. */
export interface GitResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  /** git printed more than the host takes: `stdout` ends somewhere in the middle. */
  readonly cut?: true;
}

/** The read-only file system and git the tools need. */
export interface RepoHost {
  /**
   * Runs the installed git in `root` with `args` (ADR-0065) — read-only commands only, never a
   * shell, never a prompt, no optional locks. Rejects when git cannot be started.
   */
  git(root: string, args: readonly string[], signal?: AbortSignal): Promise<GitResult>;
  /** The file's size and kind, and how many names it has on disk (absent: one); null when it does not exist. */
  stat(absPath: string): Promise<{ readonly size: number; readonly file: boolean; readonly links?: number } | null>;
  /** The path with every link resolved, forward slashes; rejects when it does not exist. */
  realpath(absPath: string): Promise<string>;
  /** At most `maxBytes` bytes from the start of the file; rejects with a `LinkedFileRefusal` for a file with a second name on disk. */
  readHead(absPath: string, maxBytes: number): Promise<Uint8Array>;
}

/** What a call brings besides its arguments. */
export interface RepoCall {
  readonly signal?: AbortSignal | undefined;
  /** How many characters one answer may have, where the caller knows the model's window. */
  readonly resultChars?: number | undefined;
}

/** The caps of one call — what keeps a tool result from filling a small model's context. */
export const REPO_LIMITS = {
  /** Paths a listing shows before it folds into folders. */
  listEntries: 300,
  /** Matching lines a search shows. */
  grepLines: 100,
  /** Characters of one matching line. */
  lineChars: 240,
  /** Lines one read shows by default, and at most, where the model's window is not known. */
  readLines: 400,
  /** Bytes of a file the tool reads at all; a bigger file is read up to here. */
  readBytes: 512 * 1024,
  /** Commits one log shows by default, and at most. */
  logDefault: 20,
  logMax: 50,
} as const;
