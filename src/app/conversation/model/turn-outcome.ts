/**
 * What an ended turn means for the window (D-313, D-314): a turn that names where it was written is sent, whatever
 * else its result says; one that does not is not sent and throws, so the words go back. Kept apart from
 * `model-conversation.ts`, which holds the conversation's state.
 */
import { cancelledError } from '../../../../shared/abort';
import { type ChatNoteTurn, afterWriteLine, type TurnResult } from '../../../../shared/conversation';
import type { I18n } from '../../../../shared/i18n';

/**
 * D-314: a written turn (it names its `conversationId`) resolves — never cancelled by a Stop that came late, and an
 * `error` that came with it joins its `afterWrite`. A turn not written throws: cancelled, or its error.
 */
export function writtenOrThrow(result: TurnResult): TurnResult {
  if (result.conversationId === undefined) {
    if (result.cancelled === true) {
      throw cancelledError();
    }
    if (result.error !== undefined) {
      throw new Error(result.error);
    }
    return result;
  }
  const { cancelled: _late, error, ...written } = result;
  return error === undefined ? written : { ...written, afterWrite: [...(written.afterWrite ?? []), { step: 'other', reason: error }] };
}

/** D-314: the line beside a written answer, each failed step in the catalog's words; null when none failed. */
export function writtenLine(result: TurnResult, t: I18n['t']): string | null {
  return afterWriteLine(result.afterWrite, t);
}

/** D-313: the words of every turn the window shows from `index` to the end — what a restart may cut. */
export function shownFrom(turns: readonly ChatNoteTurn[], index: number): string[] {
  return turns.slice(index).map((turn) => turn.text);
}
