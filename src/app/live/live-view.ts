import type { LiveBuildsStatus, LiveRunError, LiveSwitchKind } from '../../../shared/ipc-api';

/**
 * What the rail's build control shows (req-1012), from the live home's status: nothing while there is
 * nothing to do; a trial in this window (Accept first, Reject behind it); a switch on its way (its step); a trial
 * that did not start (why, once); an offer (Try, with its milestone titles and what it changes); or the one build
 * to go back to. A trial no launcher works on any more and that does not run here is stuck: it is cleared or
 * rejected, never left as an action-less "switching". Pure, so the menu and the About block read the same answer.
 */
export type LiveMode = 'none' | 'trial' | 'switching' | 'stuck' | 'failed' | 'offer' | 'back';

export interface LiveView {
  readonly mode: LiveMode;
  /** The build the mode is about. */
  readonly build: string | null;
  /** Whether the rail control carries the orange dot: something waits for him. */
  readonly dot: boolean;
  readonly kind: LiveSwitchKind | null;
  readonly titles: readonly string[];
  /** The launcher's step while a switch is on its way. */
  readonly step: 'building' | 'stopping' | 'starting' | 'running' | null;
  /** The previous build, when *Back* is offered beside the mode. */
  readonly backTo: string | null;
  /** A launcher works on the live home: no switch can be started until it is through. */
  readonly busy: boolean;
  /** Why the trial in this window runs without having passed its check (`live.failure.<code>`), or null. */
  readonly warning: string | null;
  /** Whether *Clear trial* is offered: a stuck trial that is not this window. */
  readonly clearable: boolean;
}

const NONE: LiveView = { mode: 'none', build: null, dot: false, kind: null, titles: [], step: null, backTo: null, busy: false, warning: null, clearable: false };

/** At most this many milestone titles stand in the menu; the rest is counted. */
export const MENU_TITLES = 5;

export function liveViewOf(status: LiveBuildsStatus | null): LiveView {
  if (status === null) {
    return NONE;
  }
  const busy = status.launcher !== null;
  const base: LiveView = { ...NONE, busy };
  const backTo = status.trial === null && status.previous !== null ? status.previous : null;
  const backKind = backTo === null ? null : status.backKind;
  if (status.trial !== null) {
    const trial = status.trial;
    const mine = trial.build === status.self;
    const shared = { ...base, build: trial.build, kind: trial.kind, step: trial.state };
    if (mine && trial.state === 'running') {
      return { ...shared, mode: 'trial', dot: true, warning: trial.warning?.code ?? null };
    }
    return busy ? { ...shared, mode: 'switching' } : { ...shared, mode: 'stuck', dot: true, clearable: !mine };
  }
  if (status.lastFailure !== null) {
    return { ...base, mode: 'failed', build: status.lastFailure.build, dot: true, backTo, kind: backKind };
  }
  if (status.offer !== null) {
    return { ...base, mode: 'offer', build: status.offer.head, dot: true, kind: status.offer.kind, titles: status.offer.titles, backTo };
  }
  return backTo === null ? base : { ...base, mode: 'back', build: backTo, kind: backKind, backTo };
}

/** A rejected build as the About block lists it. */
export interface RejectedRow {
  readonly build: string;
  readonly reason: string;
  /** No ticket carried its work: the merging session picks it up from the titles. */
  readonly noTicket: boolean;
  readonly titles: readonly string[];
  /** The tickets the build he is back on reopened. */
  readonly reopened: readonly string[];
}

export function rejectedRowsOf(status: LiveBuildsStatus | null): RejectedRow[] {
  if (status === null) {
    return [];
  }
  return [...status.rejected].reverse().map((entry) => {
    const results = status.reopened[entry.build]?.tickets ?? {};
    return {
      build: entry.build,
      reason: entry.reason,
      noTicket: entry.tickets.length === 0,
      titles: entry.titles,
      reopened: Object.keys(results).filter((id) => results[id] === 'reopened'),
    };
  });
}

/**
 * What Drey says about a switch that went wrong, by the launcher's code (`scripts/live/`); the launcher's own words
 * stay in its log. A code this build does not know reads as the general line.
 */
export const LIVE_FAILURE_KEYS: Readonly<Record<string, string>> = {
  exited: 'live.failure.exited',
  'not-ready': 'live.failure.not_ready',
  'plugins-failed': 'live.failure.plugins_failed',
  'service-not-adopted': 'live.failure.service_not_adopted',
  'runs-live': 'live.failure.runs_live',
  'runs-started': 'live.failure.runs_started',
  'app-not-closed': 'live.failure.app_not_closed',
  'service-not-stopped': 'live.failure.service_not_stopped',
  'build-failed': 'live.failure.build_failed',
  interrupted: 'live.failure.interrupted',
  'current-not-ready': 'live.failure.current_not_ready',
  'current-failed': 'live.failure.current_failed',
  'back-failed': 'live.failure.back_failed',
};

export function liveFailureKey(code: string | null | undefined): string {
  return (code !== null && code !== undefined ? LIVE_FAILURE_KEYS[code] : undefined) ?? 'live.failure.other';
}

/** Why main did not hand a switch over. */
export const LIVE_ERROR_KEYS: Readonly<Record<LiveRunError, string>> = {
  busy: 'live.error.busy',
  'not-offered': 'live.error.not_offered',
  'not-live': 'live.error.not_live',
  'spawn-failed': 'live.error.spawn_failed',
};
