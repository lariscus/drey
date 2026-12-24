/**
 * req-812 — a rename or move the owner confirmed on Pia's *Rename note* card (`ctx.vault.moveNote`, SDK 1.140).
 * It is the base's `vault_move`, run without its approval dialog because his click was the approval: links and
 * attachments follow (ADR-0059), open tabs re-key and unsaved ones are patched in their buffer (ADR-0071), the
 * app's own folders stay refused. Then every chat note bound to the old path (`note: <vault>::<path>`) is bound
 * to the new one, so the chat on the note stays its chat.
 */
import { chatBindingKey, rebindChatNote } from '../shared/chat-binding';
import type { VaultStatus } from '../shared/ipc-api';
import type { McpToolResult, VaultCallOptions } from '../shared/vault-tools';

/** What the move needs of the app: the vault tools, the registry, the chat notes' files. */
export interface OwnerMoveDeps {
  readonly tools: { call(name: string, args: Record<string, unknown>, options?: VaultCallOptions): Promise<McpToolResult> };
  /** The rights an attachment needs to go along: the card names only the note. */
  readonly attachments: () => VaultCallOptions['attachments'];
  readonly vaults: () => readonly VaultStatus[];
  readonly listMarkdown: (vaultId: string, under: string) => Promise<string[]>;
  readonly read: (path: string, vaultId: string) => Promise<string>;
  /** A write the Files tree and open tabs see at once (the announced round). */
  readonly writeAnnounced: (path: string, content: string, vaultId: string) => Promise<void>;
}

export interface OwnerMoveInput {
  readonly vaultId: string;
  readonly from: string;
  readonly to: string;
}

export type OwnerMoveResult = { readonly ok: true; readonly path: string; readonly text: string; readonly chats: number } | { readonly ok: false; readonly error: string };

/** The call's options: the one vault, written at once, the app's folders kept out. */
const optionsOf = (vaultId: string, attachments: VaultCallOptions['attachments']): VaultCallOptions => ({ scope: [vaultId], write: 'auto', protectAppFolders: true, origin: 'assistant', attachments });

const textOf = (result: McpToolResult): string => result.content.map((block) => block.text).join('\n');

export async function moveForOwner(deps: OwnerMoveDeps, input: OwnerMoveInput): Promise<OwnerMoveResult> {
  const result = await deps.tools.call('vault_move', { from: input.from, to: input.to, vault: input.vaultId }, optionsOf(input.vaultId, deps.attachments()));
  const text = textOf(result);
  if (result.isError === true) {
    return { ok: false, error: text.replace(/^Error: /, '') };
  }
  const path = result.movedTo ?? input.to;
  const chats = await rebindChats(deps, chatBindingKey(input.vaultId, input.from), chatBindingKey(input.vaultId, path));
  return { ok: true, path, text, chats };
}

/** Binds every chat note of every vault that names `from` to `to`; how many changed. A note that cannot be read or written is skipped. */
async function rebindChats(deps: OwnerMoveDeps, from: string, to: string): Promise<number> {
  let changed = 0;
  for (const vault of deps.vaults()) {
    const dir = vault.chatsDir ?? 'chats';
    const files = await deps.listMarkdown(vault.id, dir).catch(() => [] as string[]);
    for (const file of files) {
      const text = await deps.read(file, vault.id).catch(() => null);
      const rebound = text === null ? null : rebindChatNote(text, from, to);
      if (rebound !== null && (await deps.writeAnnounced(file, rebound, vault.id).then(() => true, () => false))) {
        changed += 1;
      }
    }
  }
  return changed;
}
