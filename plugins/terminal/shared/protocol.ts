/**
 * The terminal plugin's IPC contract (req-601a, ADR-0122):
 * what the renderer may ask the plugin's main over `plugin:invoke`, and what
 * main pushes back over `plugin:event`. The renderer never names an
 * executable or arguments — only a profile id and a folder, which main
 * checks (`main/start-folder.ts`).
 *
 * Every invoke payload crosses a trust boundary, so each method has a guard
 * that turns `unknown` into its typed payload or throws; the handlers in
 * `main/` call nothing else.
 */

import type { CheckTypedPayload, CheckTypedResult, TypeFailure } from './typed-command';

/** What a profile runs. */
export type TerminalProfileKind = 'pwsh' | 'powershell' | 'cmd' | 'gitbash' | 'wsl' | 'devshell' | 'custom';

/**
 * Where a profile came from (req-601c): the built-ins, one of
 * Windows Terminal's generators (PowerShell, Visual Studio, WSL), a JSON
 * fragment another installer left, Git Bash next to the installed git, the
 * hosts of `~/.ssh/config`, the owner's custom profiles in Windows Terminal's `settings.json`, or an own
 * profile from Settings → Terminal.
 */
export type TerminalProfileSource = 'builtin' | 'powershell' | 'visualstudio' | 'wsl' | 'git' | 'fragment' | 'windowsterminal' | 'ssh' | 'own';

export interface TerminalProfile {
  readonly id: string;
  readonly name: string;
  readonly kind: TerminalProfileKind;
  /** True for a profile found on this machine, false for a built-in or an own one. */
  readonly detected: boolean;
  readonly source: TerminalProfileSource;
  /** Hidden in Settings: not in the picker, still startable by id (a restored pane). */
  readonly hidden: boolean;
  /** The profile *New terminal* starts. Exactly one visible profile has it. */
  readonly isDefault: boolean;
  /**
   * What it runs, for Settings → Terminal to show and to copy into an own
   * profile (req-601c). Display only: `spawn` still takes the id alone.
   */
  readonly program: string;
  readonly args: readonly string[];
}

export interface SpawnPayload {
  readonly profileId: string;
  readonly cwd: string;
  readonly cols: number;
  readonly rows: number;
  /** The owner chose this very folder: `cwd` holds also for a profile that starts in one of its own. */
  readonly here?: true;
  /** A command to type at the new shell's first prompt, without Enter (`typed-command.ts`). `cwd` then holds for every profile. */
  readonly typed?: string;
}

export interface SpawnResult {
  readonly sessionId: string;
  readonly title: string;
  readonly pid: number;
  /**
   * The Windows build the session's ConPTY belongs to (req-601b), absent
   * elsewhere: xterm.js leaves the reflow on resize to a ConPTY that does it
   * itself (`TerminalHandle.setConpty`).
   */
  readonly conptyBuild?: number;
  /** The folder the shell started in, links followed: what relative paths in its output are read against. */
  readonly cwd?: string;
}

/**
 * Why main could not start a shell (D-181): the pane names it in one
 * sentence. A cause outside this list is thrown and reads as the general
 * *The terminal could not start.*
 */
export type SpawnFailureReason = 'shell' | 'folder_missing' | 'folder_outside' | 'module' | 'host';

export const SPAWN_FAILURE_REASONS: readonly SpawnFailureReason[] = ['shell', 'folder_missing', 'folder_outside', 'module', 'host'];

/** `spawn`'s answer when the shell could not start for a known reason; `detail` goes to the console. */
export interface SpawnFailure {
  readonly failed: SpawnFailureReason;
  readonly detail: string;
}

export function isSpawnFailure(value: unknown): value is SpawnFailure {
  return (
    typeof value === 'object' &&
    value !== null &&
    SPAWN_FAILURE_REASONS.includes((value as { failed?: unknown }).failed as SpawnFailureReason)
  );
}

export interface WritePayload {
  readonly sessionId: string;
  readonly data: string;
}

export interface ResizePayload {
  readonly sessionId: string;
  readonly cols: number;
  readonly rows: number;
}

/**
 * Flow control: the renderer acknowledges what xterm.js has parsed (its
 * `write` callback). `bytes` counts the `chunk.length` of the acknowledged
 * `data` frames — the same unit the host counts when it sends.
 */
export interface AckPayload {
  readonly sessionId: string;
  readonly bytes: number;
}

export interface SessionPayload {
  readonly sessionId: string;
}

/** `adopt` (req-988): a pane takes a command run another plugin started, or a terminal that ran on, sized to its grid. */
export interface AdoptPayload {
  readonly sessionId: string;
  readonly cols: number;
  readonly rows: number;
}

/** What the pane needs of an adopted run: the session, what it printed so far, how it looks. */
export interface AdoptResult {
  readonly sessionId: string;
  readonly title: string;
  readonly pid: number;
  /** The newest part of the output before the pane took it, to write first. */
  readonly replay: string;
  readonly conptyBuild?: number;
  /** It ended while its workspace was not in front. */
  readonly exitCode?: number;
  /** As {@link SpawnResult.cwd}; absent once it ended. */
  readonly cwd?: string;
}

/** `locate`: a path as a program printed it, and the folder of its terminal for a relative one. */
export interface LocatePayload {
  readonly path: string;
  readonly folder: string;
}

/** A file of the open workspace: the folder it stands in and its path there, with `/`. */
export interface LocatedFile {
  readonly vaultId: string;
  readonly path: string;
}

/** The panel's tabs with the terminals in them; `readSession` reads them back. */
export interface KeptLayout {
  readonly tabs: readonly unknown[];
  readonly active: number;
}

/** No tab at all. */
export const KEPT_NOTHING: KeptLayout = { tabs: [], active: 0 };

/** The terminals that ran on while their workspace was not in front (ADR-0149). */
export interface KeptTerminalsResult extends KeptLayout {
  readonly sessions: readonly string[];
  /** Terminals of another workspace run on: the layout of the last start is theirs, not this one's. */
  readonly elsewhere: boolean;
}

export interface PickResult {
  readonly path: string | null;
}

export interface ClosingPayload {
  readonly sessionIds: readonly string[];
}

export interface BusyResult {
  /** Whether a program other than the shell itself is attached to the session's console: the dot of a tab. */
  readonly busy: boolean;
}

/** The invoke methods and their payloads (renderer → main). */
export interface TerminalInvokeMap {
  /** Every profile, hidden ones included, the default first (req-601c). */
  readonly profiles: { readonly payload: null; readonly result: readonly TerminalProfile[] };
  /** Detects the profiles again (Settings → Terminal's *Refresh profiles*) and returns them. */
  readonly refresh: { readonly payload: null; readonly result: readonly TerminalProfile[] };
  /** Settings → Terminal: the system's file / folder picker for an own profile; null when cancelled. */
  readonly pickProgram: { readonly payload: null; readonly result: PickResult };
  readonly pickFolder: { readonly payload: null; readonly result: PickResult };
  readonly spawn: { readonly payload: SpawnPayload; readonly result: SpawnResult | SpawnFailure };
  /** Whether a new terminal could take this command, and with which profile; starts nothing. */
  readonly checkTyped: { readonly payload: CheckTypedPayload; readonly result: CheckTypedResult };
  /** Answers once the command of a `spawn` with `typed` stands at the prompt (null), or why it does not. */
  readonly typed: { readonly payload: SessionPayload; readonly result: TypeFailure | null };
  /** Whether the output of a terminal names a file of the open workspace; null otherwise. */
  readonly locate: { readonly payload: LocatePayload; readonly result: LocatedFile | null };
  readonly write: { readonly payload: WritePayload; readonly result: void };
  readonly resize: { readonly payload: ResizePayload; readonly result: void };
  readonly ack: { readonly payload: AckPayload; readonly result: void };
  readonly kill: { readonly payload: SessionPayload; readonly result: void };
  readonly busy: { readonly payload: SessionPayload; readonly result: BusyResult };
  /** In how many of these terminals something runs that ends with them, windows opened from them included. Slow: before a question only. */
  readonly closing: { readonly payload: ClosingPayload; readonly result: number };
  /** How the panel's terminals stand, at every change: they run on when the page or Drey goes, and come back like this. */
  readonly layout: { readonly payload: KeptLayout; readonly result: void };
  /** The terminals of the workspace in front that ran on. */
  readonly kept: { readonly payload: null; readonly result: KeptTerminalsResult };
  /** The plugin is switched off: the terminals of the other workspaces end too. */
  readonly endKept: { readonly payload: null; readonly result: void };
  /** Takes a command run of this window (`terminal.takeRun`, req-988) or a terminal that ran on into a pane. */
  readonly adopt: { readonly payload: AdoptPayload; readonly result: AdoptResult };
}

export type TerminalMethod = keyof TerminalInvokeMap;

/** A batch of a session's output. `seq` grows by one per frame of that session. */
export interface DataEvent {
  readonly sessionId: string;
  readonly chunk: string;
  readonly seq: number;
}

export interface ExitEvent {
  readonly sessionId: string;
  readonly exitCode: number;
  readonly signal?: number;
}

/** The events and their data (main → renderer). */
export interface TerminalEventMap {
  readonly data: DataEvent;
  readonly exit: ExitEvent;
  /** Terminals of an earlier Drey were found after the panel had asked for them (`kept`). */
  readonly found: null;
}

export type TerminalEventName = keyof TerminalEventMap;

/** Output batching: at most one `data` frame per session per this many ms … */
export const BATCH_INTERVAL_MS = 8;
/** … or per this much output, whichever comes first. */
export const BATCH_MAX_SIZE = 64 * 1024;
/** Flow control: the PTY pauses above this many unacknowledged units … */
export const FLOW_HIGH_WATERMARK = 128 * 1024;
/** … and resumes below this many. */
export const FLOW_LOW_WATERMARK = 16 * 1024;

/** Bounds for a terminal grid; anything else is a bad request, not a resize. */
export const MAX_COLS = 2000;
export const MAX_ROWS = 1000;
/** One `write` larger than this is refused (a paste that large goes in pieces). */
export const MAX_WRITE_LENGTH = 1024 * 1024;
const MAX_ID_LENGTH = 200;
const MAX_CLOSING = 200;
const MAX_LAYOUT_LENGTH = 1024 * 1024;
const MAX_PATH_LENGTH = 4096;
/** An ack can never exceed what flow control lets through, plus one frame. */
const MAX_ACK = FLOW_HIGH_WATERMARK * 64;

export class TerminalProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TerminalProtocolError';
  }
}

function record(payload: unknown, method: string): Record<string, unknown> {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new TerminalProtocolError(`terminal.${method}: payload must be an object`);
  }
  return payload as Record<string, unknown>;
}

function text(raw: Record<string, unknown>, key: string, method: string, max: number, allowEmpty = false): string {
  const value = raw[key];
  if (typeof value !== 'string' || (!allowEmpty && value.length === 0) || value.length > max) {
    throw new TerminalProtocolError(`terminal.${method}: ${key} must be a string of at most ${max} characters`);
  }
  return value;
}

function int(raw: Record<string, unknown>, key: string, method: string, min: number, max: number): number {
  const value = raw[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new TerminalProtocolError(`terminal.${method}: ${key} must be an integer from ${min} to ${max}`);
  }
  return value;
}

export function parseSpawn(payload: unknown): SpawnPayload {
  const raw = record(payload, 'spawn');
  return {
    profileId: text(raw, 'profileId', 'spawn', MAX_ID_LENGTH),
    cwd: text(raw, 'cwd', 'spawn', MAX_PATH_LENGTH),
    cols: int(raw, 'cols', 'spawn', 1, MAX_COLS),
    rows: int(raw, 'rows', 'spawn', 1, MAX_ROWS),
    ...(raw['here'] === true ? { here: true } : {}),
    ...(raw['typed'] === undefined ? {} : { typed: text(raw, 'typed', 'spawn', MAX_WRITE_LENGTH) }),
  };
}

export function parseLocate(payload: unknown): LocatePayload {
  const raw = record(payload, 'locate');
  return { path: text(raw, 'path', 'locate', MAX_PATH_LENGTH), folder: text(raw, 'folder', 'locate', MAX_PATH_LENGTH, true) };
}

export function parseWrite(payload: unknown): WritePayload {
  const raw = record(payload, 'write');
  return {
    sessionId: text(raw, 'sessionId', 'write', MAX_ID_LENGTH),
    data: text(raw, 'data', 'write', MAX_WRITE_LENGTH, true),
  };
}

export function parseResize(payload: unknown): ResizePayload {
  const raw = record(payload, 'resize');
  return {
    sessionId: text(raw, 'sessionId', 'resize', MAX_ID_LENGTH),
    cols: int(raw, 'cols', 'resize', 1, MAX_COLS),
    rows: int(raw, 'rows', 'resize', 1, MAX_ROWS),
  };
}

export function parseAck(payload: unknown): AckPayload {
  const raw = record(payload, 'ack');
  return {
    sessionId: text(raw, 'sessionId', 'ack', MAX_ID_LENGTH),
    bytes: int(raw, 'bytes', 'ack', 0, MAX_ACK),
  };
}

export function parseSession(payload: unknown, method: 'kill' | 'busy' | 'typed'): SessionPayload {
  const raw = record(payload, method);
  return { sessionId: text(raw, 'sessionId', method, MAX_ID_LENGTH) };
}

export function parseClosing(payload: unknown): ClosingPayload {
  const { sessionIds } = record(payload, 'closing');
  if (!Array.isArray(sessionIds) || sessionIds.length > MAX_CLOSING || !sessionIds.every((id): id is string => typeof id === 'string' && id.length <= MAX_ID_LENGTH)) {
    throw new TerminalProtocolError('terminal.closing: sessionIds must be a list of session ids');
  }
  return { sessionIds };
}

export function parseLayout(payload: unknown): KeptLayout {
  const { tabs, active } = record(payload, 'layout');
  if (!Array.isArray(tabs) || typeof active !== 'number' || !Number.isInteger(active) || JSON.stringify(tabs).length > MAX_LAYOUT_LENGTH) {
    throw new TerminalProtocolError('terminal.layout: tabs must be a layout');
  }
  return { tabs, active };
}

export function parseAdopt(payload: unknown): AdoptPayload {
  const raw = record(payload, 'adopt');
  return {
    sessionId: text(raw, 'sessionId', 'adopt', MAX_ID_LENGTH),
    cols: int(raw, 'cols', 'adopt', 1, MAX_COLS),
    rows: int(raw, 'rows', 'adopt', 1, MAX_ROWS),
  };
}
