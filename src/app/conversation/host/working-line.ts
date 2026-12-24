/**
 * D-180 (SDK 1.130): the working line of a session a target's thread
 * streams says how long the session has been quiet — `Working · nothing for
 * 4 minutes` once its last sign of life (`ConversationThread.workingSince`)
 * is a minute old; before that, and without a stamp, the target's own words.
 * Pure: the view redraws it on its own clock (`WORKING_TICK_MS`).
 */
import type { ConversationThread, DreyPluginApi } from '../../../../shared/plugin-api/renderer';

/** From when a quiet session says so: a model that writes sends something every few seconds. */
export const QUIET_AFTER_MS = 60_000;

/** How often the view redraws a quiet working line, so its minutes count on. */
export const WORKING_TICK_MS = 30_000;

/** The working line's words, or null when the thread has none; `ticking` says the line will change with time (the view keeps a clock). */
export function workingLine(
  i18n: Pick<DreyPluginApi['i18n'], 't'>,
  thread: Pick<ConversationThread, 'working' | 'workingSince'>,
  nowMs: number,
): { readonly text: string; readonly ticking: boolean } | null {
  if (thread.working === undefined || thread.working === '') {
    return null;
  }
  const since = thread.workingSince === undefined ? Number.NaN : Date.parse(thread.workingSince);
  const quietMs = nowMs - since;
  if (Number.isNaN(quietMs) || quietMs < QUIET_AFTER_MS) {
    return { text: thread.working, ticking: !Number.isNaN(quietMs) };
  }
  return { text: i18n.t('conversation.target.working_quiet', { minutes: Math.floor(quietMs / 60_000) }), ticking: true };
}
