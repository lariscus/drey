/** The Sessions tab's header facts and the Process view (board 8b). */
import type { I18n } from '../../../../../shared/i18n';
import type { SessionRun, StreamEvent } from '../../../../../shared/service-window/contract';
import { compact, joinParts, shortRef, spanSince } from './format';
import { busySilent, isLive } from './session-list';
import { mcpStats } from './stream-rows';

export interface FactVm {
  readonly label: string;
  /** A mono lead (the session ref), drawn before the value. */
  readonly mono: string | null;
  readonly value: string;
}

export interface ProcessRowVm {
  readonly label: string;
  readonly value: string;
}

/** `S-20261101T1000-nut1 · pid 19877 · asked by you`. */
export function idLine(i18n: I18n, run: SessionRun): string {
  return joinParts([
    run.id,
    run.pid === null ? null : i18n.t('service_window.detail.pid', { pid: run.pid }),
    ...run.tags,
  ]);
}

function harnessFact(run: SessionRun): string {
  return joinParts([run.provider, run.model]);
}

function tokenParts(i18n: I18n, tokensIn: number, cached: number, tokensOut: number): string {
  const input = compact(i18n, tokensIn);
  return joinParts([
    cached > 0
      ? i18n.t('service_window.fact.tokens_in_cached', { input, cached: compact(i18n, cached) })
      : i18n.t('service_window.fact.tokens_in', { input }),
    i18n.t('service_window.fact.tokens_out', { output: compact(i18n, tokensOut) }),
  ]);
}

/**
 * The run's tokens: the harness's totals once a turn ended; D-180: before that the model calls' own figures where
 * the harness reports each call, else — a live run — *not reported yet*, with the context size when
 * the harness says it, never a `0 in · 0 out` that reads as nothing spent.
 */
function tokensFact(i18n: I18n, run: SessionRun): string {
  if (run.tokensIn > 0 || run.tokensOut > 0) {
    return tokenParts(i18n, run.tokensIn, run.cacheReadTokens, run.tokensOut);
  }
  const calls = run.callTokens;
  if (calls !== null && (calls.input > 0 || calls.output > 0)) {
    return tokenParts(i18n, calls.input, calls.cached, calls.output);
  }
  if (!isLive(run)) {
    return tokenParts(i18n, 0, 0, 0);
  }
  const context = run.contextTokens;
  return context !== null && context > 0
    ? i18n.t('service_window.fact.tokens_not_reported_context', { context: compact(i18n, context) })
    : i18n.t('service_window.fact.tokens_not_reported');
}

/**
 * D-177: what the worker is doing, from the stream's last event — the run is live only while the reaper finds
 * its process (every minute), so a silent busy turn is a living worker thinking or hung, not a dead one.
 */
function activityFact(i18n: I18n, run: SessionRun, nowMs: number): string {
  if (!isLive(run) || run.held) {
    return '';
  }
  const at = new Date(run.lastActivity);
  if (Number.isNaN(at.getTime())) {
    return '';
  }
  const time = i18n.formatTime(at);
  if (run.turn !== 'busy') {
    return i18n.t('service_window.fact.activity_quiet', { time });
  }
  return busySilent(run, nowMs)
    ? i18n.t('service_window.fact.activity_silent', { time, span: spanSince(i18n, run.lastActivity, nowMs) })
    : i18n.t('service_window.fact.activity_writing', { time });
}

function mcpFact(i18n: I18n, events: readonly StreamEvent[]): string {
  const stats = mcpStats(events);
  if (stats.calls === 0) {
    return '';
  }
  const calls = [
    i18n.t('service_window.fact.mcp_calls', { count: stats.calls }),
    stats.refused > 0 ? i18n.t('service_window.fact.mcp_refused', { count: stats.refused }) : '',
  ]
    .filter((part) => part !== '')
    .join(', ');
  return joinParts([...stats.servers, calls]);
}

export function sessionFacts(
  i18n: I18n,
  run: SessionRun,
  events: readonly StreamEvent[],
  nowMs: number = Date.now(),
): readonly FactVm[] {
  return [
    { label: i18n.t('service_window.fact.harness'), mono: null, value: harnessFact(run) },
    {
      label: i18n.t('service_window.fact.session_ref'),
      mono: run.sessionRef === null ? null : shortRef(run.sessionRef),
      value: run.sessionRef === null ? '' : i18n.t('service_window.fact.resumable'),
    },
    { label: i18n.t('service_window.fact.tokens'), mono: null, value: tokensFact(i18n, run) },
    { label: i18n.t('service_window.fact.activity'), mono: null, value: activityFact(i18n, run, nowMs) },
    { label: i18n.t('service_window.fact.mcp'), mono: null, value: mcpFact(i18n, events) },
    ...run.facts.map(({ label, value }): FactVm => ({ label, mono: null, value })),
  ];
}

export function processRows(i18n: I18n, run: SessionRun): readonly ProcessRowVm[] {
  const row = (key: 'pid' | 'state' | 'harness' | 'started' | 'ended' | 'worktree' | 'session_ref', value: string): ProcessRowVm => ({
    label: i18n.t(`service_window.process.${key}`),
    value,
  });
  const stamp = (iso: string | null): string => (iso === null ? '' : i18n.formatDateTime(new Date(iso)));
  return [
    row('pid', run.pid === null ? '' : String(run.pid)),
    row('state', run.state),
    row('harness', joinParts([run.provider, run.model])),
    row('started', stamp(run.startedAt)),
    row('ended', stamp(run.endedAt)),
    row('worktree', run.folder),
    row('session_ref', run.sessionRef ?? ''),
    ...run.process,
  ];
}
