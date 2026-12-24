import type { SpawnFailureReason } from '../shared/protocol';

/**
 * Why a pane could not start (D-181): main's reasons for a refused spawn,
 * plus the two only the renderer sees — xterm itself did not load (`view`),
 * or the plugin's main part is not running (`off`) — and `unknown` for
 * anything else.
 */
export type PaneFailure = SpawnFailureReason | 'view' | 'off' | 'unknown';

const TEXT_KEYS = {
  shell: 'terminal.state.failed_shell',
  folder_missing: 'terminal.state.failed_folder_missing',
  folder_outside: 'terminal.state.failed_folder_outside',
  module: 'terminal.state.failed_module',
  host: 'terminal.state.failed_host',
  view: 'terminal.state.failed_view',
  off: 'terminal.state.failed_off',
  unknown: 'terminal.state.failed',
} as const satisfies Readonly<Record<PaneFailure, string>>;

/** The catalog key of the one sentence the failed pane shows. */
export function failureTextKey(failure: PaneFailure): (typeof TEXT_KEYS)[PaneFailure] {
  return TEXT_KEYS[failure];
}

/**
 * A `spawn` invoke that threw: the plugin host's refusal when the plugin has
 * no running main part (switched on after Drey started, or its activation
 * failed) is `off`; a lost IPC or anything else stays `unknown`.
 */
export function invokeFailure(error: unknown): PaneFailure {
  const message = error instanceof Error ? error.message : String(error);
  return /has no active main entry/.test(message) ? 'off' : 'unknown';
}
