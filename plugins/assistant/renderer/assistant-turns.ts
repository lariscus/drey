/**
 * The Assistant's asks as turns of the base (ADR-0133, req-878): each ask is a turn on the responder
 * `assistant`, its task id the turn id, its request the turn's base fields and the Assistant's own blocks (req-945), and Stop is the turn's cancel. The
 * panel's questions are the base conversation's turns (req-962); these are the others: a comment's answer, a review pass. A cancelled turn rejects with the cancellation the
 * panel shows quietly, a failed one with its error — as the plugin's own `ask` did.
 */
import type { AfterWriteFailure, DreyPluginApi, ModelTurnParts, TurnHandle, TurnResult } from '../../../shared/plugin-api/renderer';
import { uid } from './uid.js';
import type { RefusedAttachment, TurnAttachment } from '../../../shared/conversation';
import { ASSISTANT_RESPONDER_ID, type AskRequest, type AssistantOutcome } from '../shared/ask.js';
import { askBlocks, askNote } from '../shared/ask-turn.js';

/** What a turn of the Assistant hands back (the engine's `ChatAskResult`). */
export interface AssistantTurnResult {
  chatPath: string;
  outcome: AssistantOutcome;
  /** Milestone 857's later change: what main left out of the message, each with its reason. */
  refused?: readonly RefusedAttachment[];
  /** D-314: the turn is written, but these steps after the write failed; the caller says so beside its answer. */
  afterWrite?: readonly AfterWriteFailure[];
  /** The words may not go into a comment thread: the conversation read a *Private* folder (`words-only.ts`). */
  held?: true;
}

/**
 * D-314's review (L2): what a written turn hands back. Its detail may not have reached the window (main drops one it
 * cannot send and says so in `afterWrite`); then the chat it was written into and its text stand in for it,
 * and whether the words may go into a thread is not known, so they do not.
 */
function landedTurn(result: TurnResult): AssistantTurnResult {
  const detail = result.detail as AssistantTurnResult | undefined;
  const base: AssistantTurnResult = detail ?? { chatPath: result.conversationId ?? '', outcome: { kind: 'answer', text: result.text }, held: true };
  return {
    ...base,
    ...(result.refused === undefined || result.refused.length === 0 ? {} : { refused: result.refused }),
    ...(result.afterWrite === undefined ? {} : { afterWrite: result.afterWrite }),
  };
}

/** The text a stopped turn rejects with: `isCancellation` reads it as Stop, not as a fault. */
export const TURN_ABORTED = 'The turn was aborted.';

/** How many Stops of asks not started yet are kept (as `ConversationTurns` keeps early Stops). */
const STOPPED_LIMIT = 32;

export interface AssistantTurns {
  /** `taskId` names the turn (Stop's handle); absent = a fresh one. */
  ask(request: AskRequest, taskId?: string): Promise<AssistantTurnResult>;
  /** Stop for the turn `taskId`; one not started from here falls back to the generation's cancel. */
  cancel(taskId: string): Promise<boolean>;
}

/**
 * An ask as the parts of a turn (req-962: the base's conversation sends the panel's, `ask` below the others), and
 * whether the vault list could not be read.
 * The ask's parts and whether the vault registry could not be read. The turn's vaults: every vault of the workspace in
 * front (SDK 1.185; the Vault chip was removed, owner 2026-12-20) — none for a reply in a thread or a review pass, which
 * are about their note alone. Review of private-connections: an unreadable registry no longer fails the ask; it goes
 * without vaults (so without vault tools — nothing of a vault is read), and the caller says so once (`vaultsUnread`).
 */
export async function askTurnParts(api: Pick<DreyPluginApi, 'conversations'>, request: AskRequest): Promise<{ readonly parts: ModelTurnParts; readonly vaultsUnread: boolean }> {
  const aboutNote = request.reply !== undefined || request.review !== undefined;
  let vaults: string[] = [];
  let unread = false;
  if (!aboutNote) {
    try {
      vaults = [...(await api.conversations.turnVaults({ strict: true }))];
    } catch {
      unread = true;
    }
  }
  return { parts: partsWith(request, vaults), vaultsUnread: unread };
}

function partsWith(request: AskRequest, vaults: string[]): ModelTurnParts {
  const note = askNote(request);
  return {
    web: request.web,
    vaults,
    // req-945: no `extra` — the note and what only the Assistant asks ride as its own blocks; main reads the rest.
    blocks: askBlocks(request),
    // Review of 95f3e3f18: the note by its path and vault; the base binds the editor's text, main decides it.
    ...(note === undefined ? {} : { note }),
    // req-944 (SDK 1.169): what he attached rides as the turn's attachments, which the responder reads first.
    attachments: [
      ...request.images.map((path) => ({ kind: 'image' as const, path })),
      // No text from here: main reads a file, the base a tab's text from the editor, bound to its path.
      ...request.extraFiles.map((file): TurnAttachment =>
        file.snapshotOf === undefined ? { kind: 'file', path: file.path } : { kind: 'scratch', path: file.snapshotOf, snapshot: file.path },
      ),
    ],
  };
}

export function createAssistantTurns(api: Pick<DreyPluginApi, 'conversations' | 'llm'>): AssistantTurns {
  const running = new Map<string, TurnHandle>();
  /** Asks stopped before their turn started; the oldest go first (a Stop of an ask that never comes is not kept). */
  const stopped = new Set<string>();
  const stop = (taskId: string): void => {
    stopped.add(taskId);
    for (const old of stopped) {
      if (stopped.size <= STOPPED_LIMIT) {
        break;
      }
      stopped.delete(old);
    }
  };

  return {
    ask: async (request, given) => {
      const taskId = given ?? uid();
      // An unreadable vault list: the turn goes without vaults; this older path has no notice line to say it in.
      const { parts } = await askTurnParts(api, request);
      // Stop pressed while the vaults were resolved: nothing goes out.
      if (stopped.delete(taskId)) {
        throw new Error(TURN_ABORTED);
      }
      const handle = api.conversations.startTurn(
        ASSISTANT_RESPONDER_ID,
        {
          turnId: taskId,
          conversation: { id: request.chatPath },
          text: request.question,
          ...parts,
        },
      );
      running.set(taskId, handle);
      try {
        const result = await handle.result;
        // D-314: a turn that names where it was written is sent — a late Stop or an error after the write is said beside it.
        if (result.conversationId === undefined) {
          if (result.cancelled === true) {
            throw new Error(TURN_ABORTED);
          }
          if (result.error !== undefined) {
            throw new Error(result.error);
          }
        }
        const landed = landedTurn(result);
        return result.error === undefined ? landed : { ...landed, afterWrite: [...(landed.afterWrite ?? []), { step: 'other', reason: result.error }] };
      } finally {
        running.delete(taskId);
      }
    },
    cancel: (taskId) => {
      const handle = running.get(taskId);
      if (handle === undefined) {
        stop(taskId);
        return api.llm.cancelTask(taskId);
      }
      handle.cancel();
      return Promise.resolve(true);
    },
  };
}
