import { CANCELLED_MESSAGE, cancelledError } from '../../../../shared/abort';
import { refusedNotice, isNotInChatsFolder, type TurnResult } from '../../../../shared/conversation';
import type { I18n } from '../../../../shared/i18n';
import { ipcErrorMessage } from '../../../../shared/ipc-error';

/** The lines under a conversation: a quiet notice, or an error. */
export interface TurnLine {
  readonly notice?: string;
  readonly error?: string;
}

/** What an ended turn says: a Stop is the quiet notice, everything else the error line. */
export function lineOfFailure(error: unknown, t: I18n['t']): TurnLine {
  const message = ipcErrorMessage(error);
  if (/abort/i.test(message) || message === CANCELLED_MESSAGE) {
    return { notice: t('conversation.model.cancelled') };
  }
  return { error: isNotInChatsFolder(error) ? t('conversation.chat.not_in_folder') : message };
}

/** `notice` and what main left out of the message (milestone 857's later change), as one line; null = nothing to say. */
export function withRefused(notice: string | null, result: TurnResult, t: I18n['t']): string | null {
  const refused = result.refused === undefined || result.refused.length === 0 ? '' : refusedNotice(result.refused, t);
  return [notice ?? '', refused].filter((line) => line !== '').join(' ') || null;
}

/** `work`, or a rejection at once when `signal` aborts: whoever hangs cannot hold the conversation. A late result is dropped. */
export function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = (): void => reject(cancelledError());
    if (signal.aborted) {
      stop();
    }
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}
