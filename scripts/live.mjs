#!/usr/bin/env node
/**
 * req-1012: the live builds launcher (ADR-0140). The owner starts Drey from the live home with
 * it, and the app hands every switch to it as a detached process (a switch never runs inside the app it replaces).
 *
 *   node scripts/live.mjs start [<sha>]            run the current build (name the first one once)
 *   node scripts/live.mjs try <sha|latest> [--force] [--timeout <s>]
 *                                                  build if missing, switch, health check, fall back on failure
 *   node scripts/live.mjs accept                   the trial becomes the main build
 *   node scripts/live.mjs reject [--reason "..."] [--force]
 *                                                  back to the current build; the trial is never offered again
 *   node scripts/live.mjs back [--force]           the previous build once more (one level)
 *   node scripts/live.mjs status [--json]          state, builds, the offer and what each switch changes
 *   node scripts/live.mjs clear [--reject] [--reason "..."]
 *                                                  close a trial whose app is gone (interrupted, or rejected)
 *   node scripts/live.mjs dismiss                  forget the shown failure of a trial
 *
 * Every command but `status` holds `<live home>/launcher.lock`: a second launcher refuses while one works, and so does
 * a build by hand (`live-build.mjs`).
 *   node scripts/live.mjs config [--repo <dir>] [--branch <name>]
 *
 * `--home <dir>` names the live home (default: `DREY_LIVE_HOME`, else `Drey-live` beside the main checkout).
 * `--force` switches even while work runs on a Drey Service that has to change; with `try` it also builds a commit whose
 * lockfile differs from the one installed. `--timeout` overrides, for one
 * switch, how long a build may take to be ready; `live.json`'s `timeouts` sets it for good (180 s and 120 s).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { liveHomeFor, logTo, parseArgs, realDeps } from './live/live-cli.mjs';
import { dismissFailure } from './live/live-state.mjs';
import { liveStatus } from './live/live-status.mjs';
import { holding } from './live/live-lock.mjs';
import { accept, back, clearTrial, reject, start, tryBuild } from './live/live-switch.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

async function resolveTarget(deps, target) {
  if (target === 'latest') {
    const offer = deps.git === null ? null : await deps.git.offer(deps.home.read());
    if (offer === null) {
      throw new Error('no gated build is ahead of the current one');
    }
    return offer.head;
  }
  return deps.git === null ? target : deps.git.shortSha(target);
}

const COMMANDS = {
  start: (deps, { args }) => start(deps, { sha: args[0] ?? null }),
  try: async (deps, { args, flags }) => {
    if (args[0] === undefined) {
      throw new Error('try wants a commit or `latest`');
    }
    const result = await tryBuild(deps, { target: await resolveTarget(deps, args[0]), force: flags.force === true });
    deps.log(result.outcome === 'running' ? `trying ${result.state.trial.build} (${result.kind}): accept or reject it` : `the build did not start (${result.reason}); back on ${result.state.current}`);
    return result;
  },
  accept: (deps) => accept(deps),
  reject: (deps, { flags }) => reject(deps, { reason: typeof flags.reason === 'string' ? flags.reason : '', force: flags.force === true }),
  back: (deps, { flags }) => back(deps, { force: flags.force === true }),
  clear: (deps, { flags }) => clearTrial(deps, { reject: flags.reject === true, reason: typeof flags.reason === 'string' ? flags.reason : '' }),
  dismiss: (deps) => {
    deps.home.write(dismissFailure(deps.home.read()));
  },
  config: (deps, { flags }) => {
    const state = deps.home.read();
    const source = { repo: typeof flags.repo === 'string' ? path.resolve(flags.repo) : state.source.repo, branch: typeof flags.branch === 'string' ? flags.branch : state.source.branch };
    deps.home.write({ ...state, source });
    deps.log(`source: ${source.repo ?? '(none)'} · ${source.branch}`);
  },
  status: async (deps, { flags }) => {
    const status = await liveStatus(deps);
    console.log(flags.json === true ? JSON.stringify(status) : JSON.stringify(status, null, 2));
  },
};

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  const command = COMMANDS[parsed.command];
  if (command === undefined) {
    throw new Error(`unknown command "${parsed.command}"; see the head of scripts/live.mjs`);
  }
  const asked = typeof parsed.flags.timeout === 'string' ? Number(parsed.flags.timeout) : NaN;
  const timeoutSeconds = Number.isFinite(asked) && asked > 0 ? asked : undefined;
  const deps = realDeps(liveHomeFor(parsed.flags, HERE), { timeoutSeconds });
  if (parsed.command === 'status') {
    if (parsed.flags.json === true) {
      deps.log = logTo(deps.home, { quiet: true });
    }
    await command(deps, parsed);
    return;
  }
  // One launcher at a time: every other command holds the lock from its first step to its last.
  await holding(deps.lock, parsed.command, () => command(deps, parsed)).catch((error) => {
    deps.log(`${parsed.command} stopped${error.code === undefined ? '' : ` (${error.code})`}: ${error.message}`);
    throw error;
  });
}

main().catch((error) => {
  console.error(`live: ${error.message}`);
  process.exitCode = 1;
});
