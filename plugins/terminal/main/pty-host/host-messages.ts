/**
 * The messages between the plugin's main and the PTY host (the Electron
 * `utilityProcess` that alone loads node-pty, ADR-0122). Main has already
 * checked the profile, the folder and the environment; the host only runs
 * what it is told and reports back.
 */

export interface HostSpawnRequest {
  readonly type: 'spawn';
  readonly reqId: number;
  readonly sessionId: string;
  readonly file: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly cols: number;
  readonly rows: number;
}

export interface HostBusyRequest {
  readonly type: 'busy';
  readonly reqId: number;
  readonly sessionId: string;
}

export type HostRequest = HostSpawnRequest | HostBusyRequest;

export type HostCommand =
  | HostRequest
  | { readonly type: 'write'; readonly sessionId: string; readonly data: string }
  | { readonly type: 'resize'; readonly sessionId: string; readonly cols: number; readonly rows: number }
  | { readonly type: 'ack'; readonly sessionId: string; readonly bytes: number }
  | { readonly type: 'kill'; readonly sessionId: string }
  | { readonly type: 'shutdown' };

/** What the host knows about a failed spawn (D-181): node-pty would not load, or the shell's file is missing. */
export type HostFailureReason = 'module' | 'shell';

export interface HostSpawnValue {
  readonly pid: number;
  readonly title: string;
}

export interface HostBusyValue {
  readonly busy: boolean;
}

export type HostReply =
  | { readonly type: 'reply'; readonly reqId: number; readonly ok: true; readonly value: HostSpawnValue | HostBusyValue }
  | { readonly type: 'reply'; readonly reqId: number; readonly ok: false; readonly error: string; readonly reason?: HostFailureReason };

export type HostNotice =
  | HostReply
  | { readonly type: 'data'; readonly sessionId: string; readonly chunk: string }
  | { readonly type: 'exit'; readonly sessionId: string; readonly exitCode: number; readonly signal?: number };

/** Narrows a message from the host; anything malformed is dropped by the caller. */
export function isHostNotice(message: unknown): message is HostNotice {
  if (typeof message !== 'object' || message === null) {
    return false;
  }
  const type = (message as { type?: unknown }).type;
  return type === 'reply' || type === 'data' || type === 'exit';
}

/** Narrows a message from main inside the host. */
export function isHostCommand(message: unknown): message is HostCommand {
  if (typeof message !== 'object' || message === null) {
    return false;
  }
  const type = (message as { type?: unknown }).type;
  return (
    type === 'spawn' ||
    type === 'busy' ||
    type === 'write' ||
    type === 'resize' ||
    type === 'ack' ||
    type === 'kill' ||
    type === 'shutdown'
  );
}
