/**
 * req-1012: the live home's state, `live.json`, and every change of it as a pure function — the slot /
 * trial / accept model of ADR-0140. The launcher (`live-switch.mjs`) reads it, calls one of these and
 * writes the result; nothing here touches a process or a file.
 *
 * The shape:
 *   current      the build he runs (short sha), null before the first slot
 *   previous     the one build `back` returns to; one level deep, gone once the next build is accepted
 *   trial        { build, from, startedAt, state: 'building'|'stopping'|'starting'|'running', kind, warning } or null;
 *                `warning` { code, reason } when a trial runs without having passed its check (left running, slow)
 *   rejected     [{ build, reason, at, tickets, titles }] — never offered again
 *   serviceFrom  the slot the live Drey Service runs from (its folder is kept while it runs), or null
 *   app          { build, pid, processStart, startedAt }: the app the launcher started last; only that process —
 *                pid, start time and image matching — is ever closed
 *   lastFailure  { build, code, reason, log, at } of the last switch that went wrong, shown once in Drey: `code` is
 *                what the UI says (a catalog key), `reason` the detail for the log
 *   userData     Drey's user data as the last healthy build reported it (its ready marker), for the snapshots
 *   source       { repo, branch }: where builds and offers come from
 *   timeouts     { readySeconds, serviceSeconds }: how long a started build may take to report ready, and then to
 *                adopt or start Drey Service; a slow but healthy start (a large vault) needs them raised, not a fallback
 */

export const LIVE_STATE_VERSION = 1;
export const DEFAULT_BRANCH = 'main';
export const DEFAULT_TIMEOUTS = Object.freeze({ readySeconds: 180, serviceSeconds: 120 });

export function emptyLiveState() {
  return {
    version: LIVE_STATE_VERSION,
    current: null,
    previous: null,
    trial: null,
    rejected: [],
    serviceFrom: null,
    app: null,
    lastFailure: null,
    source: { repo: null, branch: DEFAULT_BRANCH },
    timeouts: { ...DEFAULT_TIMEOUTS },
  };
}

const seconds = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback);

function timeoutsOf(raw) {
  return { readySeconds: seconds(raw?.readySeconds, DEFAULT_TIMEOUTS.readySeconds), serviceSeconds: seconds(raw?.serviceSeconds, DEFAULT_TIMEOUTS.serviceSeconds) };
}

const text = (value) => (typeof value === 'string' ? value : '');
const strings = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []);

function rejectedEntry(entry) {
  if (typeof entry === 'string') {
    return { build: entry, reason: '', at: '', tickets: [], titles: [] };
  }
  return { build: text(entry?.build), reason: text(entry?.reason), at: text(entry?.at), tickets: strings(entry?.tickets), titles: strings(entry?.titles) };
}

/** `live.json`'s text as a state; what does not parse is left at its default, never thrown. */
export function parseLiveState(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return emptyLiveState();
  }
  if (parsed === null || typeof parsed !== 'object') {
    return emptyLiveState();
  }
  const empty = emptyLiveState();
  return {
    ...empty,
    ...parsed,
    version: LIVE_STATE_VERSION,
    rejected: Array.isArray(parsed.rejected) ? parsed.rejected.map(rejectedEntry).filter((entry) => entry.build !== '') : [],
    source: { ...empty.source, ...(parsed.source ?? {}) },
    timeouts: timeoutsOf(parsed.timeouts),
  };
}

/** Starts a trial of `build`; refuses a second one and the build already running. */
export function beginTrial(state, { build, at, kind }) {
  if (state.trial !== null) {
    throw new Error(`a trial of ${state.trial.build} is open: accept or reject it first`);
  }
  if (build === state.current) {
    throw new Error(`${build} is already the current build`);
  }
  return { ...state, trial: { build, from: state.current, startedAt: at, state: 'starting', kind } };
}

/** The trial's step while the launcher works (building, stopping the old app, starting the new one). */
export function trialStep(state, step) {
  if (state.trial === null) {
    throw new Error('there is no trial');
  }
  return { ...state, trial: { ...state.trial, state: step } };
}

/** The trial build answered its health check: it runs, and the launcher started it. */
export function trialUp(state, { app, at, serviceFrom, warning = null }) {
  const trial = { ...trialStep(state, 'running').trial, warning };
  return { ...state, trial, app: { build: trial.build, pid: app.pid, processStart: app.processStart ?? null, startedAt: at }, serviceFrom };
}

/** A switch went wrong: why, once, for the build he is on; `code` is what the UI shows, `reason` the detail. */
export function failure(state, { build, code, reason, log = '', at }) {
  return { ...state, lastFailure: { build, code, reason, log, at } };
}

/** The trial did not start (or the switch to it broke off): the trial ends, the reason waits to be shown once. */
export function trialFailed(state, { code, reason, log = '', at }) {
  if (state.trial === null) {
    throw new Error('there is no trial');
  }
  return failure({ ...state, trial: null }, { build: state.trial.build, code, reason, log, at });
}

export function dismissFailure(state) {
  return { ...state, lastFailure: null };
}

/** Accept: the trial becomes the main build, the one it replaced the only rollback. */
export function acceptTrial(state) {
  if (state.trial === null || state.trial.state !== 'running') {
    throw new Error('there is no running trial to accept');
  }
  return { ...state, previous: state.current, current: state.trial.build, trial: null };
}

/** Reject: the trial's build is recorded with why, and never offered again; the current build stays. */
export function rejectTrial(state, { reason, at, tickets, titles }) {
  if (state.trial === null) {
    throw new Error('there is no trial to reject');
  }
  const entry = { build: state.trial.build, reason, at, tickets: [...tickets], titles: [...titles] };
  return { ...state, trial: null, rejected: [...state.rejected.filter((item) => item.build !== entry.build), entry] };
}

/** Back: the previous build becomes current, once. */
export function goBack(state) {
  if (state.trial !== null) {
    throw new Error(`a trial of ${state.trial.build} is open: accept or reject it first`);
  }
  if (state.previous === null) {
    throw new Error('there is no previous build to go back to');
  }
  return { ...state, current: state.previous, previous: null };
}

export function appStarted(state, { build, app, at }) {
  return { ...state, app: { build, pid: app.pid, processStart: app.processStart ?? null, startedAt: at } };
}

/** The slots on disk that nothing holds: not current, previous, the trial, nor the folder the live service runs from. */
export function removableSlots(state, slots) {
  const keep = new Set([state.current, state.previous, state.trial?.build, state.serviceFrom].filter((sha) => sha !== null && sha !== undefined));
  return slots.filter((sha) => !keep.has(sha)).sort();
}

const hashOf = (stamp) => (typeof stamp === 'string' && stamp.includes('#') ? stamp.slice(stamp.indexOf('#') + 1) : null);

/** `app` when both builds carry the same Drey Service code (the `fleetBuildStamp` hash), else `app-and-service`. */
export function switchKind(fromStamp, toStamp) {
  const from = hashOf(fromStamp);
  return from !== null && from === hashOf(toStamp) ? 'app' : 'app-and-service';
}

/**
 * What a switch changes, judged by the service that runs: its own stamp (it may come from a checkout or another build,
 * not from the slot the switch leaves) against the target's. A service that follows Drey (`with-drey`, the background
 * service off) leaves 10 s after the last Drey closed — longer than a build takes to start — so with it the app is
 * never switched alone: it is stopped cleanly once no run is live, and the new build starts its own.
 */
export function liveSwitchKind({ service, fromStamp, toStamp }) {
  if (service?.mode === 'with-drey') {
    return 'app-and-service';
  }
  return switchKind(service?.build ?? fromStamp, toStamp);
}

/**
 * What a switch does to the running Drey Service: `keep` it (the app only changes, live runs go on), `stop` it (the
 * new build starts its own), `none` (no service runs), or `refuse` while runs are live and the service must change.
 */
export function serviceDecision({ kind, serviceLive, liveRuns, force }) {
  if (!serviceLive) {
    return { action: 'none' };
  }
  if (kind === 'app') {
    return { action: 'keep' };
  }
  return liveRuns.length > 0 && !force ? { action: 'refuse', runs: [...liveRuns] } : { action: 'stop' };
}

/** The slot the service runs from after a switch to `target`: unchanged when kept, the new build's otherwise. */
export function serviceFromAfter(decision, { before, target }) {
  return decision.action === 'keep' ? before : target;
}
