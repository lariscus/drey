/** The Sessions tab's left list (board 8b): summary line, rows, the ended-today group. */
import type { I18n } from '../../../../../shared/i18n';
import type { ServiceSnapshot, SessionRun } from '../../../../../shared/service-window/contract';
import { joinParts, spanSince } from './format';

export type SessionDot = 'running' | 'held' | 'off' | 'failed';

export interface SessionRowVm {
  readonly key: string;
  readonly title: string;
  readonly detail: string;
  readonly dot: SessionDot;
  readonly live: boolean;
  readonly held: boolean;
  /** The icon button: stop ends the run, release lets a held session go. */
  readonly buttonLabel: string;
}

export interface SessionListVm {
  readonly summary: string;
  readonly live: readonly SessionRowVm[];
  readonly endedCount: number;
  readonly ended: readonly SessionRowVm[];
}

/** D-177: a busy turn counts as silent once its stream has been quiet this long. */
export const SILENT_AFTER_MS = 60_000;

/** A live run's worker in the middle of a turn with no event for {@link SILENT_AFTER_MS}. */
export function busySilent(run: SessionRun, nowMs: number): boolean {
  const last = new Date(run.lastActivity).getTime();
  return run.turn === 'busy' && !Number.isNaN(last) && nowMs - last >= SILENT_AFTER_MS;
}

export function isLive(run: SessionRun): boolean {
  return run.state === 'starting' || run.state === 'running' || run.state === 'stopping';
}

function activityPart(i18n: I18n, run: SessionRun, nowMs: number): string {
  // The record is there, its process not yet.
  if (run.state === 'starting') {
    return i18n.t('service_window.sessions.state.queued');
  }
  if (run.held) {
    return i18n.t('service_window.sessions.held_line');
  }
  if (run.turn === 'busy') {
    // D-177: a turn whose worker has said nothing for a while — thinking, or hung — says since when
    return busySilent(run, nowMs)
      ? i18n.t('service_window.sessions.writing_quiet', { span: spanSince(i18n, run.lastActivity, nowMs) })
      : i18n.t('service_window.sessions.writing');
  }
  return i18n.t('service_window.sessions.quiet', { span: spanSince(i18n, run.lastActivity, nowMs) });
}

function rowOf(i18n: I18n, run: SessionRun, nowMs: number): SessionRowVm {
  const live = isLive(run);
  const { title } = run;
  let dot: SessionDot = 'off';
  if (live) {
    dot = run.held ? 'held' : 'running';
  } else if (run.state === 'failed') {
    dot = 'failed';
  }
  return {
    key: run.key,
    title,
    detail: joinParts([
      run.provider,
      run.model,
      run.turns === null ? null : i18n.t('service_window.sessions.turn', { turn: run.turns }),
      live ? activityPart(i18n, run, nowMs) : run.state,
    ]),
    dot,
    live,
    held: run.held,
    buttonLabel: i18n.t(run.held ? 'service_window.sessions.release' : 'service_window.sessions.stop', { name: title }),
  };
}

/** `words`: by part, what it says of its sessions; one without words for its `counted` ones has none counted apart. */
export function sessionList(i18n: I18n, runs: readonly SessionRun[], nowMs: number, words: ServiceSnapshot['sessions']): SessionListVm {
  const live = runs.filter(isLive);
  const ended = runs.filter((run) => !isLive(run));
  return {
    summary: joinParts([
      i18n.t('service_window.sessions.count', { count: live.length }),
      ...Object.entries(words).map(([part, { counted }]) => counted?.replace('{count}', String(live.filter((run) => run.part === part && run.counted).length))),
      i18n.t('service_window.sessions.held', { count: live.filter((run) => run.held).length }),
    ]),
    live: live.map((run) => rowOf(i18n, run, nowMs)),
    endedCount: ended.length,
    ended: ended.map((run) => rowOf(i18n, run, nowMs)),
  };
}
