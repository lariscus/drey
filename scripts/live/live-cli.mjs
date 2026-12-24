/**
 * req-1012: what `live.mjs` and `live-build.mjs` share — the arguments, where the live home is, and the
 * real ports the switches run on.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { defaultLiveHome, defaultUserData, engineHomeOf, LiveHome } from './live-home.mjs';
import { LiveGit } from './live-git.mjs';
import { LiveProcesses } from './live-proc.mjs';
import { LauncherLock } from './live-lock.mjs';
import { LiveService } from './live-service.mjs';
import { buildSlot } from './slot-build.mjs';

/** `cmd a b --flag value --switch` as `{ command, args, flags }`. */
export function parseArgs(argv) {
  const [command = 'status', ...rest] = argv;
  const args = [];
  const flags = {};
  for (let i = 0; i < rest.length; i += 1) {
    const word = rest[i];
    if (word.startsWith('--')) {
      const next = rest[i + 1];
      const valued = next !== undefined && !next.startsWith('--') && ['home', 'reason', 'branch', 'repo', 'timeout'].includes(word.slice(2));
      flags[word.slice(2)] = valued ? next : true;
      i += valued ? 1 : 0;
    } else {
      args.push(word);
    }
  }
  return { command, args, flags };
}

/** The main checkout of the repository a folder belongs to (the parent of git's common dir). */
export function mainCheckoutOf(dir) {
  const common = execFileSync('git', ['-C', dir, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', windowsHide: true }).trim();
  return path.dirname(common);
}

/**
 * The live home: `--home`, else `DREY_LIVE_HOME`, else — for the launcher inside a slot — the home the slot lies in,
 * else `Drey-live` beside the main checkout of `scriptsDir`'s repository.
 */
export function liveHomeFor(flags, scriptsDir, env = process.env) {
  if (typeof flags.home === 'string') {
    return path.resolve(flags.home);
  }
  if (env.DREY_LIVE_HOME) {
    return path.resolve(env.DREY_LIVE_HOME);
  }
  const slot = path.dirname(scriptsDir);
  const builds = path.dirname(slot);
  if (path.basename(builds) === 'builds' && existsSync(path.join(path.dirname(builds), 'live.json'))) {
    return path.dirname(builds);
  }
  return defaultLiveHome(mainCheckoutOf(scriptsDir));
}

/** A log line on stdout (unless `quiet`) and in `<home>/logs/live.log`. */
export function logTo(home, { quiet = false } = {}) {
  return (line) => {
    const stamped = `${new Date().toISOString()} ${line}`;
    if (!quiet) {
      console.log(line);
    }
    try {
      mkdirSync(path.join(home.root, 'logs'), { recursive: true });
      appendFileSync(path.join(home.root, 'logs', 'live.log'), `${stamped}\n`);
    } catch {
      // the console line is enough
    }
  };
}

/** The real ports of the switches; `timeoutSeconds` (`--timeout`) overrides `live.json`'s `timeouts.readySeconds`. */
export function realDeps(root, { timeoutSeconds } = {}) {
  const home = new LiveHome(root);
  const state = home.read();
  const log = logTo(home);
  const repo = state.source.repo;
  const git = repo === null ? null : new LiveGit(repo);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const procs = new LiveProcesses({ sleep });
  return {
    home,
    log,
    lock: new LauncherLock(root, { procs }),
    paths: { engineHome: engineHomeOf(), userData: state.userData ?? defaultUserData() },
    service: new LiveService(engineHomeOf()),
    procs,
    clock: { now: () => new Date().toISOString(), sleep },
    git,
    repo: { workOf: (from, to) => (git === null ? Promise.resolve({ tickets: [], titles: [] }) : git.workOf(from, to)) },
    build: async (sha, { force = false } = {}) => {
      if (repo === null) {
        throw new Error('the live home names no source repository: build the first slot with live-build.mjs');
      }
      await buildSlot({ home, source: repo, git: git.git, sha, force, log });
    },
    timeouts: { readyMs: (timeoutSeconds ?? state.timeouts.readySeconds) * 1000, serviceMs: state.timeouts.serviceSeconds * 1000 },
  };
}
