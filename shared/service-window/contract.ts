/**
 * The service window's contract (req-165/166, ADR-0092): what the window process's main side
 * (`electron/service-window/`) hands its renderer
 * (`apps/service-window/`) over the preload bridge `window.serviceWindow`.
 *
 * The window owns no state: every value here is read from Drey Service's
 * control API or its sessions' API at the moment it is asked for. What a part
 * shows of itself comes in its own words (`plugin-api/service-view.ts`); the
 * window draws it and knows no part. Tokens never cross into the renderer: main
 * holds them and the renderer names what it wants, never a URL.
 *
 * Types and constants only; no Node, no Electron, no Angular.
 */

/** Exit code of a window process that found another one holding the single-instance lock: it handed its arguments over and leaves. */
export const HANDED_OVER_EXIT = 3;

/** The IPC channels between the window's preload and its main side. */
export const SERVICE_WINDOW_CHANNELS = {
  snapshot: 'service-window:snapshot',
  runs: 'service-window:runs',
  stream: 'service-window:stream',
  instruction: 'service-window:instruction',
  logTail: 'service-window:log-tail',
  component: 'service-window:component',
  run: 'service-window:run',
  copyAttach: 'service-window:copy-attach',
  openWorktree: 'service-window:open-worktree',
  openDrey: 'service-window:open-drey',
  quitService: 'service-window:quit-service',
  windowControl: 'service-window:window-control',
  /** main → renderer: one {@link ServiceWindowEvent}. */
  event: 'service-window:event',
  /** main → renderer: show a tab (the tray's entries). */
  showTab: 'service-window:show-tab',
} as const;

import type { ComponentAction, ServiceComponentRowState } from '../plugin-api/service-part';
import type { ServiceBlock, ServiceSession } from '../plugin-api/service-view';

export type { ComponentAction } from '../plugin-api/service-part';
export type ComponentState = ServiceComponentRowState;
/** A session with the part it belongs to. */
export interface SessionRun extends ServiceSession {
  readonly part: string;
  /** Names it in the window: two parts may give the same id. `<part>/<id>`. */
  readonly key: string;
}

/** The part's words for its sessions. */
export interface SessionWords {
  /** For its `counted` ones, `{count}` in place of the number; null: none are counted apart. */
  readonly counted: string | null;
  /** What it says below a session; null for nothing. */
  readonly note: string | null;
}

export type ServiceWindowTab = 'components' | 'sessions' | 'logs';

/** A component of the service as its part has it drawn. */
export interface ComponentFacts {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly state: ComponentState;
  readonly actions: readonly ComponentAction[];
  /** The log can be narrowed to its lines. */
  readonly log: boolean;
}

export interface LocalModelFacts {
  /** Null while the first probe has not answered, or no local endpoint is configured. */
  readonly reachable: boolean | null;
  /** The endpoint's name for the row: `LM Studio`, or `host:port` when no preset names it. */
  readonly name: string | null;
  /** ISO time the endpoint last answered while this window process ran; null = never. */
  readonly lastSeen: string | null;
}

/** A part of the service that did not start; the service runs without it until its next start. */
export interface FailedPartFacts {
  readonly name: string;
  readonly reason: string;
}

export interface ServiceSnapshot {
  readonly running: boolean;
  readonly pid: number | null;
  /** ISO. */
  readonly startedAt: string | null;
  readonly components: readonly ComponentFacts[];
  readonly failedParts: readonly FailedPartFacts[];
  /** The sessions that are starting, running or stopping. */
  readonly liveRuns: number;
  /** What the parts show below their components. */
  readonly blocks: readonly ServiceBlock[];
  /** By part, for those that say something of their sessions. */
  readonly sessions: Readonly<Record<string, SessionWords>>;
  /** The endpoint of Drey's own LLM setting; no component of the service. */
  readonly model: LocalModelFacts;
  /** Start with Windows (`service.autostart` while the service is enabled). */
  readonly autostart: boolean;
}

/** One line of a run's normalized stream (`stream.jsonl`, the harness contract's `NormalizedEvent`). */
export interface StreamEvent {
  readonly ts: string;
  readonly kind: 'note' | 'text' | 'usage' | 'result' | 'error' | 'tool' | 'text-delta';
  readonly text?: string;
  readonly tool?: string;
  readonly detail?: string;
  readonly tokensIn?: number;
  readonly tokensOut?: number;
  readonly cacheReadTokens?: number;
  readonly changes?: { readonly added: number; readonly removed: number };
  readonly turn?: 'busy' | 'idle';
  readonly turnUsage?: {
    readonly input?: number | null;
    readonly output?: number | null;
    readonly cacheRead?: number | null;
    readonly cacheCreation?: number | null;
  };
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** One line of the service log. */
export interface LogLine {
  /** ISO. */
  readonly at: string;
  readonly level: LogLevel;
  /** `service`, `window`, or a component of a part. */
  readonly component: string;
  readonly message: string;
}

export type ServiceWindowEvent =
  /** `key`: the session's (`SessionRun.key`), as in every call below. */
  | { readonly kind: 'line'; readonly key: string; readonly event: StreamEvent }
  | { readonly kind: 'log'; readonly line: LogLine }
  /** The service came or went, or something in it changed: ask for a new snapshot and the sessions. */
  | { readonly kind: 'status' };

export type ActionReply = { readonly ok: true } | { readonly ok: false; readonly error: string };

export type RunAction = 'send' | 'interrupt' | 'resume' | 'stop';

/** `window.serviceWindow` — the preload's whole surface. */
export interface ServiceWindowApi {
  snapshot(): Promise<ServiceSnapshot>;
  /** The live runs plus today's ended ones, newest first. */
  runs(): Promise<readonly SessionRun[]>;
  stream(key: string): Promise<readonly StreamEvent[]>;
  /** The composed instruction the run started with; null when the part does not have it. */
  instruction(key: string): Promise<string | null>;
  logTail(): Promise<readonly LogLine[]>;
  component(id: string, action: ComponentAction): Promise<ActionReply>;
  /** Send (text) / interrupt / resume / stop at raw level. */
  run(key: string, action: RunAction, text?: string): Promise<ActionReply>;
  copyAttachCommand(key: string): Promise<ActionReply>;
  openWorktree(key: string): Promise<ActionReply>;
  openDrey(): Promise<void>;
  /** Asks natively first while runs live; then `POST /shutdown`. */
  quitService(): Promise<ActionReply>;
  windowControl(action: 'minimize' | 'maximize' | 'close'): void;
  /** Returns the unsubscribe. */
  onEvent(listener: (event: ServiceWindowEvent) => void): () => void;
  onShowTab(listener: (tab: ServiceWindowTab) => void): () => void;
}
