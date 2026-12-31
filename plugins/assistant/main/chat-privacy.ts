/**
 * D-293 (SDK 1.199): whether a chat note has read *Private* content, by the binding of its next turn
 * (`conversation-binding.ts`): a turn recorded it (answered or not), or a file an earlier turn carried lies in a *Private* folder now.
 * The connection's flag plays no part. A chat is `gone` only when no folder this device knows holds it: the chat of
 * another workspace is not in the active one, and is `unknown` until that one is open. No folder known at all says
 * nothing about a chat: `unknown`.
 */
import type { ConversationPrivacy } from '../../../shared/conversation';
import type { ChatNoteView } from '../shared/chat-note.js';
import { isBound } from './conversation-binding.js';
import { judgeReplay, type ReadJudge, type ReplayJudging } from './replay-access.js';

export interface ChatPrivacyPorts extends Pick<ReplayJudging, 'templateAt'> {
  /** Every folder this device knows. */
  vaults(): Promise<readonly { readonly id: string; readonly name?: string; readonly exists: boolean; readonly active?: boolean }[]>;
  /** The notes of one folder of a vault; none where the folder is missing. */
  notesIn(vaultId: string, folder: string): Promise<readonly string[]>;
  /** A chat note of the active vault. */
  note(chatId: string): Promise<Pick<ChatNoteView, 'frontmatter' | 'turns'>>;
  /** Whether a turn of this run read *Private* and the note does not say so (yet). */
  readPrivate(chatId: string): boolean;
  /** Rejects while the workspaces' lists cannot be read. */
  lists(): Promise<unknown>;
  readonly judge: ReadJudge;
}

/** May reject; the base then takes the chat as `unknown`. */
export async function chatPrivacy(chatId: string, ports: ChatPrivacyPorts): Promise<ConversationPrivacy> {
  const folder = chatId.split('/').slice(0, -1).join('/') || '.';
  if (ports.readPrivate(chatId)) {
    return 'private';
  }
  const vaults = await ports.vaults();
  const active = vaults.find((vault) => vault.active === true);
  if (active !== undefined && active.exists && (await ports.notesIn(active.id, folder)).includes(chatId)) {
    return stateOf(await ports.note(chatId), { activeVaultId: active.id, vaults }, ports);
  }
  for (const vault of vaults) {
    if (!vault.exists || (await ports.notesIn(vault.id, folder)).includes(chatId)) {
      return 'unknown';
    }
  }
  return vaults.length === 0 ? 'unknown' : 'gone';
}

/** Judged as for a reader without the flag: then a file that is gone is judged by its name. */
async function stateOf(note: Pick<ChatNoteView, 'frontmatter' | 'turns'>, place: Pick<ReplayJudging, 'activeVaultId' | 'vaults'>, ports: ChatPrivacyPorts): Promise<ConversationPrivacy> {
  if (isBound(note)) {
    return 'private';
  }
  const unreadable = await ports.lists().then(() => false, () => true);
  const held = await judgeReplay(note.turns, ports.judge, { ...place, mayReadPrivate: false, templateAt: ports.templateAt });
  return held.private ? 'private' : unreadable && held.held ? 'unknown' : 'open';
}
