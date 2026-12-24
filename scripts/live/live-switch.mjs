/**
 * req-1012: the switches of the live home — try, accept, reject, back, start, clear — over ports (the home
 * on disk, Drey Service, the app processes, git, the clock), so `live-switch.spec.mjs` runs every path with fakes and
 * `live-switch.process.spec.mjs` with real processes under a temp home.
 *
 * A switch never runs inside the app it replaces: the app hands it to a detached `live.mjs` (`electron/live/`), which
 * holds the launcher lock for the whole command (`live-lock.mjs`). When the running Drey Service carries the target's
 * code and outlives Drey, only the app is switched and live runs go on; otherwise the service is stopped cleanly once
 * no run is live (refused naming the runs; `--force` stops anyway) and the new build starts its own.
 *
 * Two rules hold on every path (ADR-0140 §3): nothing is ever restored by itself, and the owner never ends up without
 * a Drey — whatever breaks after his Drey closed, the current build is started again and the reason recorded.
 */
import { launcherSlot, pointAutostart } from './live-autostart.mjs';
import { launch } from './live-launch.mjs';
import { acceptTrial, appStarted, beginTrial, failure, goBack, liveSwitchKind, rejectTrial, removableSlots, serviceDecision, serviceFromAfter, switchKind, trialFailed, trialStep, trialUp } from './live-state.mjs';

const stampOf = (deps, sha) => deps.home.manifest(sha)?.serviceStamp ?? null;

/** A switch that stopped, with the code Drey shows for it (`live.failure.<code>`). */
export class SwitchError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/**
 * What a switch from `from` to `to` does to the service, read from the live service and its runs. A live service is
 * compared by the stamp it runs with, not by the slot it was supposed to come from.
 */
export async function planService(deps, { from, to, force }) {
  const live = await deps.service.live();
  const kind = liveSwitchKind({ service: live, fromStamp: stampOf(deps, from), toStamp: stampOf(deps, to) });
  const runs = live === null || kind === 'app' ? [] : await deps.service.liveRuns().catch(() => ['the Crew runner did not answer']);
  return { kind, force, serviceLive: live !== null, decision: serviceDecision({ kind, serviceLive: live !== null, liveRuns: runs, force }) };
}

/** Records why a switch did not even begin (nothing was closed) and throws it. */
function refuse(deps, build, error) {
  deps.home.write(failure(deps.home.read(), { build, code: error.code ?? 'switch-failed', reason: error.message, at: deps.clock.now() }));
  throw error;
}

function refusal(decision) {
  return new SwitchError('runs-live', `Drey Service changes with this build and work is running: ${decision.runs.join(', ')}. Wait until it ends, or pass --force.`);
}

/** Closes the app the live home started last (only that very process); throws when it stays open (he cancelled). */
async function closeApp(deps, state) {
  if (state.app === null || !deps.procs.running(state.app)) {
    return;
  }
  deps.log(`closing ${state.app.build} (pid ${state.app.pid})`);
  if (!(await deps.procs.stop(state.app))) {
    throw new SwitchError('app-not-closed', `Drey (pid ${state.app.pid}) did not close — nothing was switched`);
  }
}

/** After Drey closed and right before the service stops: a run that started meanwhile calls the switch off. */
async function recheckRuns(deps, plan) {
  if (plan.decision.action !== 'stop' || plan.force) {
    return;
  }
  const runs = await deps.service.liveRuns().catch(() => ['the Crew runner did not answer']);
  if (runs.length > 0) {
    throw new SwitchError('runs-started', `work started while Drey closed: ${runs.join(', ')} — the switch is called off`);
  }
}

async function stopService(deps, decision) {
  if (decision.action === 'stop' && !(await deps.service.shutdown(deps.clock.sleep))) {
    throw new SwitchError('service-not-stopped', 'Drey Service did not stop within 30 s');
  }
}

/** Start with Windows starts the build he settled on, not the slot it was registered from (`live-autostart.mjs`). */
function followAutostart(deps, sha) {
  pointAutostart({ home: deps.home, engineHome: deps.paths.engineHome, sha, log: deps.log });
}

/**
 * Starts `state.current` — never closed or killed afterwards, healthy or not — and records it. A start that is not
 * healthy is reported (unless a reason waits already); this throws only when no Drey of it runs afterwards.
 */
async function startCurrent(deps, state, { needService }) {
  followAutostart(deps, state.current);
  if (state.app !== null && state.app.build === state.current && deps.procs.running(state.app)) {
    deps.log(`${state.current} runs already (pid ${state.app.pid})`);
    return state;
  }
  const result = await launch(deps, state.current, { trial: false, needService });
  let next = appStarted(state, { build: state.current, app: result.app, at: result.at });
  next = result.userData === null ? next : { ...next, userData: result.userData };
  if (!result.ok && state.lastFailure === null) {
    next = failure(next, { build: state.current, code: result.leftRunning ? 'current-not-ready' : 'current-failed', reason: result.reason, log: result.log, at: deps.clock.now() });
  }
  deps.home.write(next);
  if (!result.ok && !result.leftRunning) {
    throw new SwitchError('current-failed', `${state.current} did not start: ${result.reason} (log: ${result.log})`);
  }
  return next;
}

/** Something broke after his Drey closed: the switch is called off, the current build starts again, why is kept. */
async function callOff(deps, error, { needService }) {
  const state = deps.home.read();
  const at = deps.clock.now();
  const code = error.code ?? 'switch-failed';
  deps.log(`the switch is called off: ${error.message}`);
  const next = state.trial !== null ? trialFailed(state, { code, reason: error.message, at }) : failure(state, { build: state.current, code, reason: error.message, at });
  deps.home.write(next);
  return startCurrent(deps, next, { needService });
}

async function prepareTrial(deps, target, force) {
  let state = beginTrial(deps.home.read(), { build: target, at: deps.clock.now(), kind: 'app' });
  if (!deps.home.slotExists(target)) {
    deps.home.write(trialStep(state, 'building'));
    try {
      await deps.build(target, { force });
    } catch (error) {
      deps.home.write({ ...deps.home.read(), trial: null });
      refuse(deps, target, new SwitchError('build-failed', `the build ${target} could not be made: ${error.message}`));
    }
  }
  const plan = await planService(deps, { from: state.current, to: target, force });
  if (plan.decision.action === 'refuse') {
    deps.home.write({ ...deps.home.read(), trial: null });
    refuse(deps, target, refusal(plan.decision));
  }
  state = { ...state, trial: { ...state.trial, kind: plan.kind, state: 'stopping' } };
  deps.home.write(state);
  return { state, plan };
}

/** The trial did not start: its service goes when it was its own, the current build starts again. */
async function fallBack(deps, plan, result) {
  if (plan.decision.action === 'stop') {
    await deps.service.shutdown(deps.clock.sleep).catch(() => false);
  }
  const failed = trialFailed(deps.home.read(), { code: result.code, reason: result.reason, log: result.log, at: deps.clock.now() });
  deps.home.write(failed);
  const back = await startCurrent(deps, failed, { needService: plan.serviceLive });
  return { outcome: 'failed-to-start', kind: plan.kind, reason: result.reason, state: back };
}

/** `try <sha>`: build the slot if missing, switch to it, check it, fall back to the current build when it fails. */
export async function tryBuild(deps, { target, force = false }) {
  const { state, plan } = await prepareTrial(deps, target, force);
  try {
    await closeApp(deps, state);
  } catch (error) {
    deps.home.write({ ...deps.home.read(), trial: null });
    refuse(deps, target, error);
  }
  let result;
  try {
    await recheckRuns(deps, plan);
    await stopService(deps, plan.decision);
    deps.home.snapshot(target, deps.paths, deps.clock.now());
    deps.home.write(trialStep(deps.home.read(), 'starting'));
    result = await launch(deps, target, { trial: true, needService: plan.serviceLive });
  } catch (error) {
    return { outcome: 'called-off', kind: plan.kind, reason: error.message, state: await callOff(deps, error, { needService: plan.serviceLive }) };
  }
  if (!result.ok && !result.leftRunning) {
    return fallBack(deps, plan, result);
  }
  const serviceFrom = serviceFromAfter(plan.decision, { before: state.serviceFrom, target });
  const warning = result.ok ? null : { code: result.code, reason: result.reason };
  const up = trialUp(deps.home.read(), { app: result.app, at: result.at, serviceFrom, warning });
  const next = result.userData === null ? up : { ...up, userData: result.userData };
  deps.home.write(next);
  return { outcome: 'running', kind: plan.kind, warning, state: next };
}

/** Removes the slots nothing holds any more; a folder still in use stays and is named. */
function sweepSlots(deps, state) {
  deps.home.clearLeftovers?.();
  // The slot start with Windows names stays until a switch points it elsewhere: a log-in must find its build.
  const autostart = launcherSlot({ home: deps.home, engineHome: deps.paths.engineHome });
  for (const sha of removableSlots(state, deps.home.slots()).filter((slot) => slot !== autostart)) {
    try {
      deps.home.removeSlot(sha);
      deps.log(`removed the build ${sha}`);
    } catch (error) {
      deps.log(`kept the build ${sha}: ${error.message}`);
    }
  }
}

/** `accept`: the trial becomes the main build; builds older than the previous one are removed. */
export function accept(deps) {
  const next = acceptTrial(deps.home.read());
  deps.home.write(next);
  followAutostart(deps, next.current);
  sweepSlots(deps, next);
  return next;
}

const trialAppOf = (state) => (state.trial !== null && state.app?.build === state.trial.build ? state.app : null);

/**
 * `clear` (and a reject while the trial does not run): a trial whose app is gone — a launcher that died, a switch
 * cut short — is closed without touching any process: recorded as interrupted, or, with `reject`, as rejected.
 */
export async function clearTrial(deps, { reject: asReject = false, reason = '' } = {}) {
  const state = deps.home.read();
  if (state.trial === null) {
    return state;
  }
  const app = trialAppOf(state);
  if (app !== null && deps.procs.running(app)) {
    throw new SwitchError('trial-running', `the trial ${state.trial.build} runs (pid ${app.pid}): accept or reject it in that Drey`);
  }
  const at = deps.clock.now();
  const work = asReject ? await deps.repo.workOf(state.current, state.trial.build).catch(() => ({ tickets: [], titles: [] })) : null;
  const next = asReject ? rejectTrial(state, { reason: reason.trim(), at, ...work }) : trialFailed(state, { code: 'interrupted', reason: `the switch to ${state.trial.build} was interrupted`, at });
  deps.home.write(next);
  return next;
}

/** `reject`: back to the current build; the trial's build is recorded with the reason and its tickets. */
export async function reject(deps, { reason = '', force = false } = {}) {
  const state = deps.home.read();
  if (state.trial === null) {
    throw new SwitchError('no-trial', 'there is no trial to reject');
  }
  if (!deps.procs.running(trialAppOf(state))) {
    return clearTrial(deps, { reject: true, reason });
  }
  const target = state.trial.build;
  const plan = await planService(deps, { from: target, to: state.current, force });
  if (plan.decision.action === 'refuse') {
    refuse(deps, target, refusal(plan.decision));
  }
  const work = await deps.repo.workOf(state.current, target).catch(() => ({ tickets: [], titles: [] }));
  await closeApp(deps, state).catch((error) => refuse(deps, target, error));
  const rejected = rejectTrial(state, { reason: reason.trim(), at: deps.clock.now(), ...work });
  let next = { ...rejected, serviceFrom: serviceFromAfter(plan.decision, { before: state.serviceFrom, target: state.current }) };
  try {
    await recheckRuns(deps, plan);
    await stopService(deps, plan.decision);
  } catch (error) {
    next = failure({ ...rejected, serviceFrom: state.serviceFrom }, { build: target, code: error.code ?? 'switch-failed', reason: error.message, at: deps.clock.now() });
  }
  deps.home.write(next);
  return startCurrent(deps, next, { needService: plan.serviceLive });
}

/** `back`: the previous build becomes current again, once; when it does not start he is put back where he was. */
export async function back(deps, { force = false } = {}) {
  const state = deps.home.read();
  const next = goBack(state);
  const plan = await planService(deps, { from: state.current, to: next.current, force });
  if (plan.decision.action === 'refuse') {
    refuse(deps, next.current, refusal(plan.decision));
  }
  await closeApp(deps, state).catch((error) => refuse(deps, next.current, error));
  try {
    await recheckRuns(deps, plan);
    await stopService(deps, plan.decision);
  } catch (error) {
    return callOff(deps, error, { needService: plan.serviceLive });
  }
  const moved = { ...next, serviceFrom: serviceFromAfter(plan.decision, { before: state.serviceFrom, target: next.current }) };
  deps.home.write(moved);
  let started;
  try {
    started = await startCurrent(deps, moved, { needService: plan.serviceLive });
  } catch (error) {
    const stay = failure(deps.home.read(), { build: next.current, code: 'back-failed', reason: error.message, at: deps.clock.now() });
    deps.home.write({ ...stay, current: state.current, previous: state.previous, serviceFrom: state.serviceFrom });
    return startCurrent(deps, deps.home.read(), { needService: plan.serviceLive });
  }
  sweepSlots(deps, started);
  return started;
}

/** `start [<sha>]`: runs the current build (naming the first one when there is none yet); an open trial is settled first. */
export async function start(deps, { sha = null } = {}) {
  let state = await clearTrial(deps);
  if (sha !== null) {
    if (state.current !== null && state.current !== sha) {
      throw new SwitchError('not-current', `the current build is ${state.current}: use try ${sha}`);
    }
    state = { ...state, current: sha };
  }
  if (state.current === null || !deps.home.slotExists(state.current)) {
    throw new SwitchError('no-build', 'no current build: make one with `node scripts/live-build.mjs <sha>`, then `live start <sha>`');
  }
  if (state.app !== null && state.app.build === state.current && deps.procs.running(state.app)) {
    deps.log(`${state.current} runs already (pid ${state.app.pid})`);
    followAutostart(deps, state.current);
    return state;
  }
  const live = await deps.service.live();
  const plan = await planService(deps, { from: null, to: state.current, force: false });
  const sameService = live !== null && switchKind(live.build, stampOf(deps, state.current)) === 'app';
  if (live !== null && !sameService && plan.decision.action === 'stop') {
    deps.log('a Drey Service of another build runs and nothing is live: it is stopped so this build starts its own');
    await stopService(deps, plan.decision);
  }
  const kept = live !== null && (sameService || plan.decision.action !== 'stop');
  state = { ...state, serviceFrom: kept ? state.serviceFrom : state.current };
  deps.home.write(state);
  return startCurrent(deps, state, { needService: false });
}
