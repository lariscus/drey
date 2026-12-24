/**
 * IPC contract, live builds part (req-1012, ADR-0140): what the running build knows about the
 * live home it was started from (`DREY_LIVE_HOME`), and the switches it hands to the launcher. Main reads the live
 * home through the launcher (`scripts/live.mjs status --json`) and starts every switch as a detached launcher
 * process — the app never switches itself. Without a live home the feature is off (`getLiveBuilds` answers null).
 */

/** What a switch changes: the app alone (Drey Service runs on, live runs go on) or the service too. */
export type LiveSwitchKind = 'app' | 'app-and-service';

/** A trial: the build under trial, where it came from, and the launcher's step. */
export interface LiveTrial {
  readonly build: string;
  readonly from: string | null;
  readonly startedAt: string;
  readonly state: 'building' | 'stopping' | 'starting' | 'running';
  readonly kind: LiveSwitchKind;
  /** A trial that runs without having passed its check (only slow, or broken but not closing): why. */
  readonly warning?: { readonly code: string; readonly reason: string } | null;
}

/** A rejected build, never offered again; its tickets are reopened with the reason by the build he is back on. */
export interface LiveRejected {
  readonly build: string;
  readonly reason: string;
  readonly at: string;
  readonly tickets: readonly string[];
  readonly titles: readonly string[];
}

/** The last switch that went wrong; the build he is on shows it once. */
export interface LiveFailure {
  readonly build: string;
  /** What Drey says (`live.failure.<code>`); the detail stays in `reason` and the logs. */
  readonly code: string;
  readonly reason: string;
  readonly log: string;
  readonly at: string;
}

/** The launcher that holds the live home's lock: while one works, no switch can be started. */
export interface LiveLauncher {
  readonly pid: number;
  readonly command: string;
  readonly at: string;
}

/** The newest gated head ahead of the current build that was not rejected. */
export interface LiveOffer {
  readonly head: string;
  readonly milestones: readonly number[];
  readonly titles: readonly string[];
  readonly kind: LiveSwitchKind;
  readonly built: boolean;
}

/** The result of the reopen after a reject, per ticket (`reopened` or why not). */
export interface LiveReopenResult {
  readonly at: string;
  readonly tickets: Readonly<Record<string, string>>;
}

/** `scripts/live.mjs status --json`, as main hands it over, plus which build this app is. */
export interface LiveBuildsStatus {
  readonly home: string;
  /** The build this app runs (`DREY_LIVE_BUILD`). */
  readonly self: string;
  readonly current: string | null;
  readonly previous: string | null;
  readonly trial: LiveTrial | null;
  readonly rejected: readonly LiveRejected[];
  readonly lastFailure: LiveFailure | null;
  readonly offer: LiveOffer | null;
  /** The newest gated head when it does not contain the current build, so it is not offered. */
  readonly offerDiverged: string | null;
  /** `git-failed` when the offer could not be read (the detail is in the launcher's log). */
  readonly offerError: string | null;
  /** The builds on disk. */
  readonly slots: readonly string[];
  readonly launcher: LiveLauncher | null;
  /** What going back to `previous` changes; null without a previous build. */
  readonly backKind: LiveSwitchKind | null;
  readonly reopened: Readonly<Record<string, LiveReopenResult>>;
}

/** A switch the owner asked for; main starts the launcher with it, detached. */
export type LiveAction =
  | { readonly kind: 'try'; readonly build: string }
  | { readonly kind: 'accept' }
  | { readonly kind: 'reject'; readonly reason: string }
  | { readonly kind: 'back' }
  | { readonly kind: 'clear' }
  | { readonly kind: 'dismiss' };

/** Why main did not hand a switch over (`live.error.<code>`). */
export type LiveRunError = 'not-live' | 'busy' | 'not-offered' | 'spawn-failed';

/** The live builds' slice of the bridge. */
export interface LiveIpc {
  /** The live home's state and offer; null when this build was not started from a live home. `fresh` skips the cache. */
  getLiveBuilds(fresh?: boolean): Promise<LiveBuildsStatus | null>;
  /** Hands a switch to the launcher; resolves once it was started (the switch itself goes on without this app). */
  runLiveAction(action: LiveAction): Promise<{ ok: true } | { ok: false; error: LiveRunError }>;
}
