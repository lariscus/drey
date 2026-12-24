import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import * as path from 'node:path';
import type { LiveAction, LiveBuildsStatus, LiveRunError } from '../../shared/ipc-api';

/**
 * The running build's side of the live home (req-1012, ADR-0140). A build the launcher started
 * carries `DREY_LIVE_HOME` and `DREY_LIVE_BUILD`; this reads the live home through the launcher its own slot carries
 * (`<slot>/scripts/live.mjs status --json`, run on its own Electron as Node) and hands each switch to that launcher as
 * a detached process, which outlives this app — the app that is replaced never runs the switch itself.
 */

type SpawnFn = (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess;

export interface LiveBuildsDeps {
  readonly env: NodeJS.ProcessEnv;
  /** The app folder: the slot (`app.getAppPath()`). */
  readonly appPath: string;
  /** Electron's binary, run as Node for the launcher. */
  readonly execPath: string;
  readonly spawn?: SpawnFn;
  readonly now?: () => number;
  readonly log?: (line: string) => void;
}

/** How long a read of the live home is kept: the offer asks git, so it is not asked on every redraw. */
export const LIVE_STATUS_TTL_MS = 60_000;
/** After a hand-over, how long no second switch is accepted: the launcher takes the lock within this. */
export const HAND_OVER_GRACE_MS = 15_000;
/** The marks of a live build; the launcher is given none of them. */
export const LIVE_MARKS = ['DREY_LIVE_HOME', 'DREY_LIVE_BUILD', 'DREY_LIVE_TRIAL'] as const;

/** The launcher's arguments for an action (the reason as one argument, never through a shell). */
export function liveArgsOf(action: LiveAction): string[] {
  switch (action.kind) {
    case 'try':
      return ['try', action.build];
    case 'reject': {
      const reason = action.reason.trim();
      return reason === '' ? ['reject'] : ['reject', '--reason', reason.startsWith('-') ? ` ${reason}` : reason];
    }
    default:
      return [action.kind];
  }
}

export class LiveBuilds {
  readonly home: string | null;
  readonly build: string | null;
  private cached: { readonly at: number; readonly status: LiveBuildsStatus | null } | null = null;
  private readonly spawnFn: SpawnFn;
  private readonly now: () => number;
  private inFlight = false;
  private handedOverAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly deps: LiveBuildsDeps) {
    const home = deps.env['DREY_LIVE_HOME'];
    const build = deps.env['DREY_LIVE_BUILD'];
    this.home = home !== undefined && home !== '' && build !== undefined && build !== '' ? home : null;
    this.build = this.home === null ? null : (build ?? null);
    this.spawnFn = deps.spawn ?? spawn;
    this.now = deps.now ?? Date.now;
  }

  get enabled(): boolean {
    return this.home !== null;
  }

  private get launcher(): string {
    return path.join(this.deps.appPath, 'scripts', 'live.mjs');
  }

  /** The launcher's environment: Electron as Node, and none of this build's live marks (`--home` names the home). */
  private launcherEnv(): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...this.deps.env, ELECTRON_RUN_AS_NODE: '1' };
    for (const mark of LIVE_MARKS) {
      delete env[mark];
    }
    return env;
  }

  /** The live home's state and offer; null without a live home or when the launcher cannot be read. */
  async status(fresh = false): Promise<LiveBuildsStatus | null> {
    if (this.home === null || this.build === null) {
      return null;
    }
    if (!fresh && this.cached !== null && this.now() - this.cached.at < LIVE_STATUS_TTL_MS) {
      return this.cached.status;
    }
    const out = await this.capture(['status', '--json', '--home', this.home]);
    let status: LiveBuildsStatus | null = null;
    try {
      status = { ...(JSON.parse(out) as Omit<LiveBuildsStatus, 'self'>), self: this.build };
    } catch {
      status = null;
    }
    this.cached = { at: this.now(), status };
    return status;
  }

  /**
   * Whether a switch may be handed over now: not while one was handed over moments ago (its launcher may not hold
   * the lock yet) or a launcher holds the live home's lock; a `try` only of the current offer or a build on disk —
   * never any revision the renderer names.
   */
  private async refusal(action: LiveAction): Promise<LiveRunError | null> {
    if (this.now() - this.handedOverAt < HAND_OVER_GRACE_MS) {
      return 'busy';
    }
    const status = await this.status(true);
    if (status === null) {
      return 'not-live';
    }
    if (status.launcher !== null) {
      return 'busy';
    }
    if (action.kind === 'try' && status.offer?.head !== action.build && !status.slots.includes(action.build)) {
      return 'not-offered';
    }
    return null;
  }

  /** Starts the launcher with the switch, detached; `dismiss` is waited for (it only writes the state). */
  async run(action: LiveAction): Promise<{ ok: true } | { ok: false; error: LiveRunError }> {
    if (this.home === null) {
      return { ok: false, error: 'not-live' };
    }
    if (this.inFlight) {
      return { ok: false, error: 'busy' };
    }
    this.inFlight = true;
    try {
      const refused = await this.refusal(action);
      return refused !== null ? { ok: false, error: refused } : await this.handOver(action, this.home);
    } finally {
      this.inFlight = false;
    }
  }

  private async handOver(action: LiveAction, home: string): Promise<{ ok: true } | { ok: false; error: LiveRunError }> {
    this.cached = null;
    const args = [this.launcher, ...liveArgsOf(action), '--home', home];
    if (action.kind === 'dismiss') {
      await this.capture(args.slice(1));
      return { ok: true };
    }
    try {
      const logs = path.join(home, 'logs');
      mkdirSync(logs, { recursive: true });
      const out = openSync(path.join(logs, `launcher-${new Date(this.now()).toISOString().replace(/[:.]/g, '-')}.log`), 'a');
      // Its working folder is the live home, never this slot: a process whose folder lies in a slot keeps that slot
      // from being removed, and the launcher outlives this app. No console, its own process group, only its log.
      try {
        const child = this.spawnFn(this.deps.execPath, args, { cwd: home, detached: true, stdio: ['ignore', out, out], env: this.launcherEnv(), windowsHide: true });
        child.unref();
      } finally {
        closeSync(out);
      }
      this.handedOverAt = this.now();
      return { ok: true };
    } catch (error) {
      this.deps.log?.(`live builds: the launcher could not be started: ${error instanceof Error ? error.message : String(error)}`);
      return { ok: false, error: 'spawn-failed' };
    }
  }

  private capture(args: readonly string[]): Promise<string> {
    return new Promise((resolve) => {
      const child = this.spawnFn(this.deps.execPath, [this.launcher, ...args], { env: this.launcherEnv(), windowsHide: true });
      let out = '';
      child.stdout?.on('data', (chunk: Buffer) => {
        out += chunk.toString('utf8');
      });
      child.once('error', () => resolve(''));
      child.once('exit', () => resolve(out));
    });
  }
}
