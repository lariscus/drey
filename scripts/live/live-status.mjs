/**
 * req-1012: `live.mjs status --json`, the one read the app makes of the live home (`electron/live/`): the
 * state, which builds exist, whether the app it started runs, the offer with its milestone titles, and what each
 * possible switch changes — `app` alone, or `app-and-service` (waits for running work). For a build not made yet
 * the kind is read from git: no change under the service's sources and the lockfile means the same service code.
 */
import { existsSync, readFileSync } from 'node:fs';
import { liveSwitchKind, switchKind } from './live-state.mjs';

const SERVICE_SOURCES = ['packages', 'shared', 'package-lock.json'];

async function kindBetween(deps, from, to, service) {
  const a = deps.home.manifest(from)?.serviceStamp ?? null;
  const b = deps.home.manifest(to)?.serviceStamp ?? null;
  if (service?.mode === 'with-drey') {
    return 'app-and-service';
  }
  if (b !== null && (a !== null || service !== null)) {
    return liveSwitchKind({ service, fromStamp: a, toStamp: b });
  }
  if (service !== null && a !== null && switchKind(service.build, a) !== 'app') {
    return 'app-and-service';
  }
  if (deps.git === null || from === null) {
    return 'app-and-service';
  }
  try {
    await deps.git.git(['diff', '--quiet', from, to, '--', ...SERVICE_SOURCES]);
    return 'app';
  } catch {
    return 'app-and-service';
  }
}

function reopenResults(deps, state) {
  const results = {};
  for (const entry of state.rejected) {
    const file = deps.home.reopenFile(entry.build);
    if (existsSync(file)) {
      try {
        results[entry.build] = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        // written half: read next time
      }
    }
  }
  return results;
}

async function offerOf(deps, state, service) {
  if (deps.git === null || state.trial !== null) {
    return { offer: null, diverged: null, error: null };
  }
  try {
    const { offer, diverged } = await deps.git.offerOrDiverged(state);
    const shown = offer === null ? null : { ...offer, kind: await kindBetween(deps, state.current, offer.head, service), built: deps.home.slotExists(offer.head) };
    return { offer: shown, diverged, error: null };
  } catch (error) {
    deps.log(`the offer could not be read: ${error.message}`);
    return { offer: null, diverged: null, error: 'git-failed' };
  }
}

export async function liveStatus(deps) {
  const state = deps.home.read();
  const service = await deps.service.live().catch(() => null);
  const { offer, diverged, error } = await offerOf(deps, state, service);
  const running = deps.procs.running(state.app) ? state.app : null;
  return {
    home: deps.home.root,
    current: state.current,
    previous: state.previous,
    trial: state.trial,
    rejected: state.rejected,
    lastFailure: state.lastFailure,
    serviceFrom: state.serviceFrom,
    source: state.source,
    slots: deps.home.slots().sort(),
    running,
    offer,
    /** The newest gated head, when it does not contain the current build and so is not offered. */
    offerDiverged: diverged,
    /** `git-failed` when the offer could not be read (the detail is in `logs/live.log`). */
    offerError: error,
    /** The launcher at work (`{ pid, command, at }`), or null: while one works, no switch can be started. */
    launcher: deps.lock?.holder() ?? null,
    backKind: state.previous === null ? null : await kindBetween(deps, state.current, state.previous, service),
    reopened: reopenResults(deps, state),
  };
}
