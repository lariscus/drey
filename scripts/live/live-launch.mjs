/**
 * req-1012: starting one build of the live home and its health check. A build is healthy when it writes
 * its ready marker (`ready/<sha>.json`: the window shown, the plugins loaded — `electron/live/live-ready.ts`) within
 * the timeout, no plugin failed to activate, and — when a Drey Service ran before the switch — the app reports that
 * it adopted or started one (`ready/<sha>.service.json` with its pid) and a service answers.
 *
 * What happens to an unhealthy build (ADR-0140 §3):
 *  - a build started as `current` (a plain start, every fallback) is never closed or killed: slow or not, it is the
 *    Drey he works in; the problem is reported and it is left running;
 *  - a trial whose window showed (`ready/<sha>.shown.json`) is never killed: a trial that is only slow is left
 *    running and counts as running (he rejects it from Drey); one that is broken gets the clean close, and stays
 *    if it does not close;
 *  - only a trial whose window never showed gets the clean close and then `/F`.
 */

/** The marks every launcher start carries; `DREY_LIVE_TRIAL` only on the build under trial. */
export function liveEnv(root, sha, trial) {
  return { DREY_LIVE_HOME: root, DREY_LIVE_BUILD: sha, ...(trial ? { DREY_LIVE_TRIAL: sha } : {}) };
}

/** What a ready marker says about the build that wrote it: null while it is fine, else the plugins that failed. */
export function readyProblem(marker) {
  const failed = Array.isArray(marker?.failedPlugins) ? marker.failedPlugins : [];
  return failed.length > 0 ? `plugins failed to load: ${failed.join(', ')}` : null;
}

/**
 * Waits until the app `pid` reports Drey Service adopted or started (the tickets plugin's marker,
 * `plugins/tickets/main/live/live-service-ready.ts`) and a service answers. A live service alone proves nothing on
 * an app-only switch: the old one answers whether the new app took it over or not.
 */
async function waitForService(deps, sha, pid, deadline) {
  while (Date.now() < deadline) {
    if (deps.home.readServiceReady(sha)?.pid === pid && (await deps.service.live()) !== null) {
      return true;
    }
    await deps.clock.sleep(500);
  }
  return false;
}

const seconds = (ms) => Math.round(ms / 1000);

/** Waits for the marker of the started app: `{ marker }` when healthy, else `{ code, detail, marker }`. */
async function healthOf(deps, sha, started, needService) {
  let exit = null;
  void started.exited.then((value) => {
    exit = value;
  });
  const deadline = Date.now() + deps.timeouts.readyMs;
  for (;;) {
    const marker = deps.home.readReady(sha);
    if (marker !== null && marker.pid === started.pid) {
      const problem = readyProblem(marker);
      if (problem !== null) {
        return { code: 'plugins-failed', detail: problem, marker };
      }
      if (needService && !(await waitForService(deps, sha, started.pid, Date.now() + deps.timeouts.serviceMs))) {
        return { code: 'service-not-adopted', detail: `Drey Service was not adopted or started within ${seconds(deps.timeouts.serviceMs)} s`, marker };
      }
      return { code: null, marker };
    }
    if (exit !== null) {
      return { code: 'exited', detail: `the app exited (code ${exit.code ?? 'none'}) before it was ready`, marker: null };
    }
    if (Date.now() > deadline) {
      return { code: 'not-ready', detail: `not ready within ${seconds(deps.timeouts.readyMs)} s`, marker: null };
    }
    await deps.clock.sleep(250);
  }
}

/** An unhealthy trial: left running when its window showed and it is only slow or will not close, else closed. */
async function endTrial(deps, sha, app, code) {
  const shown = deps.home.readShown(sha)?.pid === app.pid;
  if (shown && code === 'not-ready') {
    return true;
  }
  if (await deps.procs.stop(app, 30_000)) {
    return false;
  }
  if (shown) {
    return true;
  }
  deps.log(`${sha} (pid ${app.pid}) never showed its window and ignored the close: it is ended`);
  await deps.procs.kill(app);
  return false;
}

/**
 * Starts `sha` and checks it: `{ ok, app: { pid, processStart }, at, log, code, reason, leftRunning, userData }`.
 * `leftRunning` says the app was not closed although it is not healthy (see the head of this file).
 */
export async function launch(deps, sha, { trial, needService }) {
  deps.home.clearReady(sha);
  const at = deps.clock.now();
  const log = deps.home.logFile(sha, at);
  const started = deps.procs.start(deps.home.slotDir(sha), { env: liveEnv(deps.home.root, sha, trial), logFile: log });
  const app = { pid: started.pid, processStart: started.processStart };
  deps.log(`started ${sha} (pid ${started.pid}); waiting for it to be ready`);
  const health = await healthOf(deps, sha, started, needService);
  const userData = typeof health.marker?.userData === 'string' ? health.marker.userData : null;
  if (health.code === null) {
    return { ok: true, app, at, log, code: null, reason: null, leftRunning: false, userData };
  }
  deps.log(`${sha} is not healthy: ${health.detail} (log: ${log})`);
  let leftRunning = false;
  if (health.code !== 'exited') {
    leftRunning = trial ? await endTrial(deps, sha, app, health.code) : deps.procs.running(app);
  }
  if (leftRunning) {
    deps.log(`${sha} is left running (pid ${app.pid}): ${trial ? 'reject it from Drey if it does not settle' : 'it is the current build'}`);
  }
  return { ok: false, app, at, log, code: health.code, reason: health.detail, leftRunning, userData };
}
