/**
 * What a message of the base composer carries beside its words (split from `targets.ts`, req-945 B2): the blocks a
 * target's `send` reads as reference, and the parts of a turn a conversation takes whole (`sendTurn`, SDK 1.174).
 */
import type { ContextBlock, ContextChipId, ContextDraft, TurnAttachment, TurnRequest } from '../../../../shared/plugin-api/renderer';
import {
  BASE_DOCUMENT_CONTEXT,
  BASE_SELECTION_CONTEXT,
  missingContextBlock,
  selectionBlock,
} from '../../../../shared/conversation';
import type { ConversationPanelApi } from '../panel-api';

/** What a send carries beside the text (SDK 1.169, req-944). */
export interface TargetSendOptions {
  readonly chips?: readonly ContextChipId[];
  /** What of the text he typed himself (`TurnRequest.typed`). */
  readonly typed?: true | string;
  /** The document the note chip showed; its block rides only for that path. */
  readonly note?: string | null;
  readonly attachments?: readonly TurnAttachment[];
  /**
   * Review of req-945 B2's first commit: told the id of the chat the turn landed in (a new chat's first turn: its new
   * id), once the turn is in — the composer ties what queued to that chat, never to one shown meanwhile.
   */
  readonly landed?: (chatId: string | null) => void;
  /** The vault of `note` (SDK 1.174), for a turn taken whole. */
  readonly noteVault?: string | null;
  /**
   * Review of B1: the selection its chip showed (null: none); absent = the base's selection provider reads the editor.
   * `unsaved` (M3, review round 4): its tab was never saved.
   */
  readonly selection?: { readonly text: string; readonly path: string | null; readonly vaultId?: string; readonly unsaved?: true } | null;
  /** SDK 1.174: providers the conversation names itself, and what they read of this draft. */
  readonly reference?: { readonly on: readonly string[]; readonly options?: Readonly<Record<string, unknown>> };
}

/**
 * Gathers the chips' providers for a send (req-944). The note's block is the document the chip showed (`note`), or none: a focus that moved while the send was prepared does
 * not send another document (review of req-944).
 */
export async function sendBlocks(api: Pick<ConversationPanelApi, 'conversations' | 'i18n'>, draft: Omit<ContextDraft, 'chips'>, chips: readonly ContextChipId[], options: TargetSendOptions): Promise<readonly ContextBlock[]> {
  const note = options.note ?? null;
  const gather = (on: readonly ContextChipId[], reference?: TargetSendOptions['reference']): Promise<readonly ContextBlock[]> =>
    on.length === 0 && (reference === undefined || reference.on.length === 0)
      ? Promise.resolve([])
      : api.conversations
          .gatherContext({ ...draft, on: reference?.on ?? [], chips: on, ...(reference?.options === undefined ? {} : { options: reference.options }) })
          .catch((): readonly ContextBlock[] => (draft.signal?.aborted === true ? [] : [missingContextBlock('context', api.i18n.t('conversation.context.reference'))]));
  const other = await gather(chips, options.reference);
  const kept = other.filter((block) => (block.source !== BASE_DOCUMENT_CONTEXT || block.subject?.path === note) && (options.selection === undefined || block.source !== BASE_SELECTION_CONTEXT));
  // Review of B1: a composer that names its selection sends that one — the chip's — never the editor's read anew.
  const picked = options.selection ?? null;
  // M1: the selection's vault rides with it — its own, else the note's when it is the note's selection.
  const vaultId = picked === null ? null : (picked.vaultId ?? (picked.path !== null && picked.path === note ? (options.noteVault ?? null) : null));
  const selected = picked === null ? [] : [selectionBlock(picked.text, picked.path, vaultId, picked.unsaved === true)];
  return [...kept, ...selected];
}

/** The selection's vault, else the mark of a tab that was never saved (M3, review round 4); none for neither. */
function selectionMark(selection: NonNullable<TargetSendOptions['selection']>): { readonly vaultId: string } | { readonly unsaved: true } | Record<string, never> {
  if (selection.vaultId !== undefined) {
    return { vaultId: selection.vaultId };
  }
  return selection.unsaved === true && selection.path !== null ? { unsaved: true } : {};
}

/**
 * The parts of a turn taken whole: the note and the selection by path and vault, the attachments by path. No provider
 * gathers for it and no text rides: main reads and judges each part (`AttachmentGate`), the selection as its file.
 */
export function wholeParts(options: TargetSendOptions): Pick<TurnRequest, 'note' | 'blocks' | 'attachments'> {
  const { note, noteVault, selection } = options;
  const attachments = options.attachments ?? [];
  return {
    ...(note === undefined || note === null ? {} : { note: { path: note, ...(noteVault === undefined || noteVault === null ? {} : { vaultId: noteVault }) } }),
    ...(selection === undefined || selection === null
      ? {}
      : { blocks: [{ source: BASE_SELECTION_CONTEXT, text: '', subject: { path: selection.path, text: selection.text, ...selectionMark(selection) } }] }),
    ...(attachments.length === 0 ? {} : { attachments: [...attachments] }),
  };
}
