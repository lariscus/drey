/**
 * The vault's structural folder conventions in one place (see
 * `specs/frontmatter-schema.md`): folders the APP imposes, as opposed to
 * the user's own topic folders. Pure path predicates — no fs, shared by
 * main and renderer.
 *
 * - `templates/` — note templates; excluded from the tag index.
 * - `daily/` — one note per day (`shared/daily.ts` owns its grammar); the
 *   root folder is configurable (`AppConfig.daily.dir`, default `daily/`).
 * - the chats folder — assistant conversation notes (ADR-0048); the
 *   workspace's `chats:` key names it per main folder (req-599),
 *   `chats/` when it names none and in a plain vault. Indexed like
 *   `daily/`, and auto-saved: the chat engine appends every turn to the
 *   file itself, so an open tab follows the disk instead of holding an
 *   independent unsaved buffer (no save prompts, no exit prompt). The
 *   predicates take the folder: a caller asks the vault it is in
 *   (`VaultStatus.chatsDir`).
 * - `.drafts/` — the hidden folder where untitled scratch buffers commit
 *   at exit (bug-5); a dot-folder, invisible to tree and indexes. Files
 *   there are temp files — auto-saved and never prompted about.
 */
import { DEFAULT_CHATS_DIR, isUnderChatsDir, normalizeChatsDir } from '../packages/workspace/src/chats-folder';

export { DEFAULT_CHATS_DIR, normalizeChatsDir };
export const DRAFTS_DIR = '.drafts';

/** True when `path` lives under the chats folder `chatsDir` (vault-relative, case-insensitive). */
export function isChatNotePath(path: string, chatsDir: string): boolean {
  return isUnderChatsDir(path, chatsDir);
}

/** True when `path` lives under the hidden `.drafts/` folder. */
export function isDraftPath(path: string): boolean {
  return path === DRAFTS_DIR || path.startsWith(`${DRAFTS_DIR}/`);
}

/**
 * True when edits to `path` are saved automatically instead of waiting for
 * Ctrl+S: app-generated, app-owned files (chat notes, committed drafts).
 * Never true for an `askOnSave` scratch tab — its "save" would open the
 * Save-As dialog, which is exactly the prompt auto-save must not produce.
 */
export function isAutoSavePath(path: string, chatsDir: string): boolean {
  return isChatNotePath(path, chatsDir) || isDraftPath(path);
}

/**
 * Machine state: what Drey itself writes into a vault that is not the
 * user's content -- the hidden `.drafts/` folder (unsaved-tab snapshots of
 * the Assistant included) and the atomic-write temp files
 * `.<name>.<8 hex>.tmp` (`electron/safe-file.ts`). THE one rule for "never
 * commit this": the Git plugin keeps it out of its changes list, its
 * stage-all and its stash. Drey writes no `.gitignore` into a vault for it.
 */
const ATOMIC_TEMP_NAME = /^\..+\.[0-9a-f]{8}\.tmp$/;

/** git glob for {@link ATOMIC_TEMP_NAME} at any depth. */
const ATOMIC_TEMP_GLOB = '**/.*.[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f].tmp';

/** True when the vault-relative `path` is Drey's own machine state, not content. */
export function isMachineStatePath(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return isDraftPath(path) || ATOMIC_TEMP_NAME.test(name);
}

/** git pathspecs (relative to the vault folder) that leave machine state out of a command. */
export const MACHINE_STATE_EXCLUDES: readonly string[] = [
  `:(exclude)${DRAFTS_DIR}`,
  `:(exclude,glob)${ATOMIC_TEMP_GLOB}`,
];
