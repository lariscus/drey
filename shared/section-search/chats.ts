import { DEFAULT_CHATS_DIR, isChatNotePath } from '../structural-folders.js';

/**
 * The panel's *Include chats*: transcripts stay indexed, but drop out of a list unless they were asked for, for they repeat
 * the questions and crowd out the notes. `chatsDirs` maps a vault id to its chats folder; one it does not list uses `chats`.
 */
export function filterChatHits<T extends { path: string; vaultId?: string }>(
  hits: readonly T[],
  includeChats: boolean,
  chatsDirs: ReadonlyMap<string, string> = new Map(),
): T[] {
  return includeChats
    ? [...hits]
    : hits.filter((hit) => !isChatNotePath(hit.path, (hit.vaultId !== undefined ? chatsDirs.get(hit.vaultId) : undefined) ?? DEFAULT_CHATS_DIR));
}

/** Vault id → chats folder, from a vault list (`VaultStatus.chatsDir`). */
export function chatsDirsOf(vaults: readonly { id: string; chatsDir?: string }[]): ReadonlyMap<string, string> {
  return new Map(vaults.flatMap((vault) => (vault.chatsDir !== undefined ? [[vault.id, vault.chatsDir] as const] : [])));
}
