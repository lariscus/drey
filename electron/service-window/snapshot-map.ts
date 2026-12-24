/**
 * The service's and its sessions' answers as the window's contract shapes
 * them (req-165/166). Pure: tolerant of absent fields, so an older service or
 * part still draws.
 */
import { cutText } from '../../shared/cut-text';
import type { ServiceComponentRowState } from '../../shared/plugin-api/service-part';
import type { ServiceSessionFact } from '../../shared/plugin-api/service-view';
import type { FailedPartFacts, LogLevel, LogLine, SessionRun, StreamEvent } from '../../shared/service-window/contract';

type Json = Record<string, unknown>;

const STATES: ReadonlySet<string> = new Set(['starting', 'running', 'sleeping', 'stopped', 'failed', 'external']);
const LIVE: ReadonlySet<string> = new Set(['starting', 'running', 'stopping']);

const obj = (value: unknown): Json => (typeof value === 'object' && value !== null ? (value as Json) : {});
const str = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/** A component as `GET /status` has it. */
export interface StatusRow {
  readonly name: string;
  readonly state: ServiceComponentRowState;
  readonly detail: string | null;
}

/** The components of the service; a part that did not start is none, its row says why ({@link failedPartsOf}). */
export function componentsOf(status: Json): readonly StatusRow[] {
  const failed = list(status['notStarted']);
  return Object.entries(obj(status['components']))
    .filter(([name]) => !failed.includes(name))
    .map(([name, row]) => {
      const { state, detail } = obj(row);
      return { name, state: STATES.has(String(state)) ? (state as ServiceComponentRowState) : 'stopped', detail: str(detail) };
    });
}

export function failedPartsOf(status: Json): readonly FailedPartFacts[] {
  const components = obj(status['components']);
  return list(status['notStarted'])
    .filter((name) => typeof name === 'string')
    .map((name) => ({ name, reason: str(obj(components[name])['detail']) ?? '' }));
}

/** A session's record as its part answers it. */
export interface PartRun {
  readonly part: string;
  readonly info: Json;
}

/** Names one session of the window. */
export interface SessionName {
  readonly part: string;
  readonly id: string;
}

const SESSION_KEY = /^([a-z][a-z0-9-]*)\/([\w.:-]{1,120})$/;

/** The session a key of the window names; null for anything else. */
export function sessionNameOf(key: unknown): SessionName | null {
  const match = typeof key === 'string' ? SESSION_KEY.exec(key) : null;
  return match === null ? null : { part: match[1]!, id: match[2]! };
}

const SESSION_STATES: ReadonlySet<string> = new Set(['starting', 'running', 'stopping', 'done', 'stopped', 'failed', 'detached']);
/** How much of what a part says of a session is drawn. */
const MAX = { label: 200, text: 2_000, tags: 20, facts: 50, sessions: 500 } as const;

const text = (value: unknown, max: number = MAX.label): string | null => {
  const said = str(value);
  return said === null ? null : cutText(said, max);
};

export const isLive = ({ info }: PartRun): boolean => LIVE.has(String(info['state']));

const factsOf = (value: unknown): readonly ServiceSessionFact[] =>
  list(value).slice(0, MAX.facts).flatMap((fact) => {
    const { label, value } = obj(fact);
    const name = text(label);
    return name === null || typeof value !== 'string' ? [] : [{ label: name, value: cutText(value, MAX.text) }];
  });

function callTokensOf(value: unknown): SessionRun['callTokens'] {
  const calls = obj(value);
  return typeof value === 'object' && value !== null ? { input: num(calls['input']) ?? 0, cached: num(calls['cached']) ?? 0, output: num(calls['output']) ?? 0 } : null;
}

/** A record of a part's sessions; what it does not say, or says wrongly, is absent, and without a title it goes by its id. */
export function sessionRunOf(part: string, info: Json): SessionRun {
  const id = String(info['id'] ?? '');
  const startedAt = text(info['startedAt']) ?? '';
  return {
    part,
    key: `${part}/${id}`,
    id,
    state: SESSION_STATES.has(String(info['state'])) ? (info['state'] as SessionRun['state']) : 'failed',
    pid: num(info['pid']),
    startedAt,
    endedAt: text(info['endedAt']),
    lastActivity: text(info['lastActivity']) ?? startedAt,
    turn: info['turn'] === 'busy' || info['turn'] === 'idle' ? info['turn'] : null,
    turns: num(info['turns']),
    held: info['held'] === true,
    provider: text(info['provider']) ?? '',
    model: text(info['model']),
    sessionRef: text(info['sessionRef']),
    folder: text(info['folder'], MAX.text) ?? '',
    tokensIn: num(info['tokensIn']) ?? 0,
    cacheReadTokens: num(info['cacheReadTokens']) ?? 0,
    tokensOut: num(info['tokensOut']) ?? 0,
    callTokens: callTokensOf(info['callTokens']),
    contextTokens: num(info['contextTokens']),
    title: text(info['title']) ?? id,
    counted: info['counted'] === true,
    tags: list(info['tags']).slice(0, MAX.tags).flatMap((tag) => text(tag) ?? []),
    facts: factsOf(info['facts']),
    process: factsOf(info['process']),
  };
}

/** The records a part answered: those with an id a call can name, the live ones first when they are more than are drawn. */
export function partRunsOf(part: string, raw: unknown): readonly PartRun[] {
  const runs = list(obj(raw)['runs']).map((info) => ({ part, info: obj(info) })).filter(({ info }) => sessionNameOf(`${part}/${String(info['id'])}`) !== null);
  return [...runs.filter(isLive), ...runs.filter((run) => !isLive(run))].slice(0, MAX.sessions);
}

/** The live runs plus today's ended ones, newest first. */
export function sessionsOf(runs: readonly PartRun[], now: Date): readonly SessionRun[] {
  const today = now.toDateString();
  return runs
    .filter((run) => isLive(run) || (str(run.info['endedAt']) !== null && new Date(String(run.info['endedAt'])).toDateString() === today))
    .map(({ part, info }) => sessionRunOf(part, info))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/** A run's `stream.jsonl` text, line by line; broken lines are skipped. */
export function streamEventsOf(text: string): readonly StreamEvent[] {
  const events: StreamEvent[] = [];
  for (const line of text.split('\n')) {
    try {
      const parsed = JSON.parse(line) as StreamEvent;
      if (typeof parsed === 'object' && parsed !== null && typeof parsed.kind === 'string') {
        events.push(parsed);
      }
    } catch {
      // the tail's first line may be cut
    }
  }
  return events;
}

const LEVELS: ReadonlySet<string> = new Set(['debug', 'info', 'warn', 'error']);

/** One service log line (`<ISO> <level> <component> <message>`); null for anything else. */
export function logLineOf(line: string): LogLine | null {
  const match = /^(\S+)\s+(\S+)\s+(\S+)\s(.*)$/.exec(line.trimEnd());
  if (match === null || !LEVELS.has(match[2]!) || Number.isNaN(Date.parse(match[1]!))) {
    return null;
  }
  return { at: match[1]!, level: match[2] as LogLevel, component: match[3]!, message: match[4]!.trimStart() };
}
