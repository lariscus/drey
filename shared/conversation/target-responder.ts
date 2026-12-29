/**
 * The adapter that makes every conversation target (SDK 1.41) a responder (ADR-0133, req-878): its id, label
 * and icon name the responder, its `send` is the turn, and Stop aborts the signal `send` gets — only a target that
 * says it honours it (`stops`) is offered Stop by the composer. The thread `send` resolves with is the turn's
 * `detail`.
 * Pure and without a package import, so a plugin's renderer and its specs reach it too.
 */
import { turnAttachments, type RefusedAttachment, type TurnAttachment } from './attachments';
import { scopedTurn } from './remote-turn';
import { BASE_SELECTION_CONTEXT, flattenContext } from './context';
import { readablePath } from './readable-path';
import type { ConversationRef, ConversationResponder, TurnRequest, TurnResult } from './responder';

/**
 * What the adapter reads of a `ConversationTarget` (`shared/plugin-api/plugin-api.ts`) — named structurally, since
 * the target's own type is DOM-typed and this file is also compiled for the main process.
 */
export interface AdaptedTarget {
  readonly id: string;
  readonly label: string;
  readonly icon?: string;
  readonly stops?: boolean;
  send(text: string, options?: { readonly conversation?: ConversationRef; readonly context?: string; readonly vaults?: readonly string[]; readonly signal?: AbortSignal; readonly typed?: true | string }): Promise<{ readonly messages: readonly { readonly role: string; readonly text: string }[] }>;
  /** SDK 1.174 (req-945): takes the whole turn and runs it on its responder in main; `send` is then not called. */
  sendTurn?(turn: TurnRequest, signal: AbortSignal): Promise<{ readonly messages: readonly { readonly role: string; readonly text: string }[] }>;
}

/** The responder a target stands for. */
export function responderOfTarget(target: AdaptedTarget): ConversationResponder {
  return {
    id: target.id,
    label: target.label,
    ...(target.icon === undefined ? {} : { icon: target.icon }),
  };
}

/**
 * SDK 1.169 (req-944): a turn's attachments as the reference a target reads — a target's `send` takes text only. A
 * file rides with the text main read for it when it admitted it; one without that text was not admitted (an excluded
 * folder, the deny list, a path outside the vault) and is neither read nor named. A vault image is named; an image a
 * client sent is named as one the target cannot see.
 */
export function attachedText(attachments: readonly TurnAttachment[]): string {
  return attachments
    .map((attachment) => {
      if (attachment.kind === 'image-data') {
        return 'ATTACHED IMAGE — the owner sent an image this conversation cannot show you.';
      }
      if (attachment.kind === 'image') {
        return `ATTACHED IMAGE ${readablePath(attachment.path, attachment.vaultId)} — an image in the vault.`;
      }
      const path = attachment.kind === 'scratch' ? (attachment.snapshot ?? attachment.path) : readablePath(attachment.path, attachment.vaultId);
      return attachment.text === undefined ? '' : `ATTACHED FILE ${path} — read-only reference.\n${attachment.text}`;
    })
    .filter((part) => part !== '')
    .join('\n\n');
}

/**
 * SDK 1.174 (req-945 B2): runs one turn on a target that takes it whole (`sendTurn`); never rejects. Nothing is judged
 * or read here: every text a file, a tab or the note carries is dropped, so the target can only name them, and the
 * turn it starts on its responder is judged by main's parse and attachment gate like any desk turn. A rejection is a
 * turn not taken: `error` without a `detail`, or `cancelled` after Stop.
 */
export async function runWholeTurn(target: Required<Pick<AdaptedTarget, 'sendTurn'>>, request: TurnRequest, signal: AbortSignal): Promise<TurnResult> {
  if (signal.aborted) {
    return { text: '', cancelled: true };
  }
  try {
    const thread = await target.sendTurn(namedTurn(scopedTurn(request)), signal);
    const last = thread.messages[thread.messages.length - 1];
    return { text: last !== undefined && last.role !== 'user' ? last.text : '', detail: thread };
  } catch (error) {
    return signal.aborted ? { text: '', cancelled: true } : { text: '', error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * A turn whose parts are named only: no text a window put on the note or an attachment, no reference text (`context`,
 * a block of any source). The selection's block stays, for a selection is its text; main judges it as its file.
 */
function namedTurn(turn: TurnRequest): TurnRequest {
  const bare = <T extends object>(value: T): T => {
    const { text: _dropped, ...named } = value as T & { readonly text?: string };
    return named as T;
  };
  const { context: _context, blocks, ...rest } = turn;
  return {
    ...rest,
    ...(blocks === undefined ? {} : { blocks: blocks.filter((block) => block.source === BASE_SELECTION_CONTEXT).map((block) => ({ ...block, text: '' })) }),
    ...(turn.attachments === undefined ? {} : { attachments: turn.attachments.map(bare) }),
    ...(turn.note === undefined ? {} : { note: bare(turn.note) }),
  };
}

/**
 * The images a client sent as data, as left out: for a responder that cannot hand them to its model. The window says
 * them under the answer (`TurnResult.refused`).
 */
export function refusedImageData(attachments: readonly TurnAttachment[]): RefusedAttachment[] {
  return attachments.flatMap((one) => (one.kind === 'image-data' ? [{ path: one.mime, reason: 'unsupported' as const }] : []));
}

/** Runs one turn through the target's `send`; never rejects. */
export async function runTargetTurn(target: AdaptedTarget, request: TurnRequest, signal: AbortSignal): Promise<TurnResult> {
  // D-253: a remote turn reaches the target as the one rule leaves it (`remote-turn.ts`).
  const turn = scopedTurn(request);
  // req-883: the blocks as the one string `send` takes, after the deprecated string where a caller still sends one.
  const context = [turn.context ?? '', flattenContext(turn.blocks ?? []), attachedText(turnAttachments(turn))].filter((part) => part !== '').join('\n\n');
  const options = {
    conversation: turn.conversation, // D-293: the chat it was sent in, which may not be the open one by now
    ...(context === '' ? {} : { context }),
    ...(turn.vaults === undefined ? {} : { vaults: turn.vaults }),
    ...(turn.typed === undefined ? {} : { typed: turn.typed }),
    ...(target.stops === true ? { signal } : {}),
  };
  // Milestone 857's third later change: Stop pressed before the send (while main admitted the attachments) sends nothing.
  if (signal.aborted) {
    return { text: '', cancelled: true };
  }
  try {
    const thread = await target.send(turn.text, options);
    const last = thread.messages[thread.messages.length - 1];
    const text = last !== undefined && last.role !== 'user' ? last.text : '';
    const refused = refusedImageData(turnAttachments(turn));
    return { text, detail: thread, ...(refused.length === 0 ? {} : { refused }), ...(signal.aborted ? { cancelled: true } : {}) };
  } catch (error) {
    return signal.aborted ? { text: '', cancelled: true } : { text: '', error: error instanceof Error ? error.message : String(error) };
  }
}
