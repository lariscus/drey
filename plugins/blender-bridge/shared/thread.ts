/**
 * The Blender conversation's thread as it crosses the plugin's IPC
 * (req-638): plain data the renderer turns into the Assistant's
 * `ConversationMessage`s. Tool calls are quiet lines; a turn that could
 * not show Pia the picture carries a notice.
 */

/** The conversation target the renderer registers and main answers for (D-293). */
export const TARGET_ID = 'blender-bridge.blender';

export interface ThreadEntry {
  readonly id: string;
  readonly role: 'user' | 'agent';
  readonly at: string;
  readonly text: string;
  /** A tool call drawn as one dim line (`blender_set_prop daylight_on = false`). */
  readonly tool?: { readonly name: string; readonly summary: string; readonly ok: boolean };
  /** A failure of the turn itself (title and detail lines). */
  readonly error?: { readonly title: string; readonly lines: readonly string[] };
}

export interface ThreadState {
  readonly id: string;
  readonly title: string;
  readonly entries: readonly ThreadEntry[];
  /** One quiet line under the thread, e.g. that the provider cannot read pictures. */
  readonly notice: string | null;
  /** A turn is on its way. */
  readonly busy: boolean;
}

/** One line for a tool call: its name and its arguments, short. */
export function toolSummary(name: string, argsJson: string): string {
  let args: Record<string, unknown> = {};
  try {
    args = JSON.parse(argsJson) as Record<string, unknown>;
  } catch {
    return name;
  }
  if (typeof args['name'] === 'string' && 'value' in args) {
    return `${args['name']} = ${String(args['value'])}`;
  }
  if (typeof args['code'] === 'string') {
    const lines = args['code'].split('\n').length;
    return `${lines} line${lines === 1 ? '' : 's'}`;
  }
  const first = Object.entries(args).find(([, v]) => typeof v === 'string' || typeof v === 'number');
  return first === undefined ? '' : String(first[1]).slice(0, 80);
}
