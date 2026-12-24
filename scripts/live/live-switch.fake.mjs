/**
 * req-1012: the fake world the switch specs run in — the live home on disk under a temp folder, every
 * process and the service faked. Apps write their markers unless told otherwise; each fault a switch must survive is
 * one option.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { LiveHome } from './live-home.mjs';

export const SAME = '2026-12-01T00:00:00.000Z#svc1';
export const OTHER = '2026-12-02T00:00:00.000Z#svc2';
export const NOW = '2026-12-20T10:00:00.000Z';

export function slot(root, sha, serviceStamp) {
  mkdirSync(path.join(root, 'live', 'builds', sha), { recursive: true });
  writeFileSync(path.join(root, 'live', 'builds', sha, 'slot.json'), JSON.stringify({ sha, serviceStamp }));
}

/**
 * Options, each a list of shas or a flag:
 *  broken    exits at once          noAdopt   never adopts the service       slow     shows its window, never ready
 *  hang      never shows             stubborn  ignores the clean close        runs     the service's live runs
 *  runsAfterClose  runs that appear once an app was closed                   shutdownFails / snapshotFails
 */
export function fakeWorld(root, options = {}) {
  const { broken = [], noAdopt = [], slow = [], hang = [], stubborn = [], serviceLive = false, runs = [], runsAfterClose = null, shutdownFails = false, snapshotFails = false } = options;
  const calls = { started: [], stopped: [], killed: [], shutdowns: 0, built: [], buildOptions: [] };
  const home = new LiveHome(path.join(root, 'live'));
  if (snapshotFails) {
    home.snapshot = () => {
      throw new Error('the disk is full');
    };
  }
  let pid = 100;
  let closed = false;
  const alive = new Set();
  const service = { live: serviceLive, build: SAME };
  const marker = (file, value) => {
    mkdirSync(path.join(home.root, 'ready'), { recursive: true });
    writeFileSync(file, JSON.stringify(value));
  };
  const appStart = (slotDir, { env }) => {
    pid += 1;
    const sha = path.basename(slotDir);
    calls.started.push({ sha, env });
    if (broken.includes(sha)) {
      return { pid, processStart: `t${pid}`, exited: Promise.resolve({ code: 1 }) };
    }
    alive.add(pid);
    if (!hang.includes(sha)) {
      marker(home.shownFile(sha), { pid });
    }
    if (!hang.includes(sha) && !slow.includes(sha)) {
      marker(home.readyFile(sha), { pid, failedPlugins: [], userData: path.join(root, 'real-userdata') });
      if (!noAdopt.includes(sha)) {
        marker(home.serviceReadyFile(sha), { pid });
      }
      if (!service.live) {
        service.build = home.manifest(sha).serviceStamp;
        service.live = true;
      }
    }
    return { pid, processStart: `t${pid}`, exited: new Promise(() => undefined) };
  };
  const deps = {
    home,
    paths: { engineHome: path.join(root, 'engine'), userData: path.join(root, 'userdata') },
    service: {
      live: async () => (service.live ? { pid: 1, build: service.build } : null),
      liveRuns: async () => (closed && runsAfterClose !== null ? runsAfterClose : runs),
      shutdown: async () => {
        calls.shutdowns += 1;
        if (shutdownFails) {
          return false;
        }
        service.live = false;
        return true;
      },
    },
    procs: {
      start: appStart,
      running: (record) => record !== null && record !== undefined && alive.has(record.pid) && record.processStart === `t${record.pid}`,
      stop: async (record) => {
        calls.stopped.push(record.pid);
        const sha = calls.started[record.pid - 101]?.sha;
        if (stubborn.includes(sha)) {
          return false;
        }
        alive.delete(record.pid);
        closed = true;
        return true;
      },
      kill: async (record) => {
        calls.killed.push(record.pid);
        alive.delete(record.pid);
      },
    },
    clock: { now: () => NOW, sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 5))) },
    log: () => undefined,
    build: async (sha, options) => {
      calls.built.push(sha);
      calls.buildOptions.push(options);
      slot(root, sha, SAME);
    },
    repo: { workOf: async () => ({ tickets: ['T-0012'], titles: ['Milestone 950 - x'] }) },
    timeouts: { readyMs: 200, serviceMs: 200 },
  };
  return { deps, calls, service, alive };
}
