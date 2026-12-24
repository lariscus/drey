import type { SpawnFailureReason } from './protocol';
import { TerminalProtocolError } from './protocol';

/**
 * A command another plugin prepares (`terminal.typeCommand`): it is typed into a new terminal and stands at the
 * prompt until the owner presses Enter. The text is taken as it is or refused, never cleaned: what he read in the
 * other plugin is what stands there.
 */

/** Why a text is no command to type. */
export type CommandTextRefusal = 'empty' | 'lines' | 'hidden' | 'long';

/** Why no terminal opens for it: the text, the folder, or a default shell that cannot say when it is ready. */
export type TypeRefusal = CommandTextRefusal | 'unready_shell' | SpawnFailureReason;

/** Why the terminal opened and the command does not stand in it. */
export type TypeFailure = 'typed_first' | 'not_ready' | 'ended';

export const MAX_COMMAND_LENGTH = 2000;
const MAX_FOLDER_LENGTH = 4096;

const LINE_BREAK = /[\n\r\v\f\u0085\u2028\u2029]/;
/** Everything that has no shape of its own: controls (a tab completes), marks of direction, fillers, every space but the plain one. */
const HIDDEN = /[\p{C}\p{Default_Ignorable_Code_Point}\u2800]|[^\P{Zs} ]/u;

export function commandTextRefusal(command: string): CommandTextRefusal | null {
  if (LINE_BREAK.test(command)) {
    return 'lines';
  }
  if (HIDDEN.test(command)) {
    return 'hidden';
  }
  if (command.trim() === '') {
    return 'empty';
  }
  return command.length > MAX_COMMAND_LENGTH ? 'long' : null;
}

export interface CheckTypedPayload {
  readonly command: string;
  readonly cwd: string;
}

/** `checkTyped`'s answer: the profile the terminal would start with, or why none can take the command. */
export type CheckTypedResult = { readonly profileId: string; readonly profileName: string } | { readonly refused: TypeRefusal };

export function parseCheckTyped(payload: unknown): CheckTypedPayload {
  const { command, cwd } = (payload ?? {}) as Record<string, unknown>;
  if (typeof command !== 'string' || typeof cwd !== 'string' || cwd.length > MAX_FOLDER_LENGTH) {
    throw new TerminalProtocolError('terminal.checkTyped: command and cwd must be strings');
  }
  return { command, cwd };
}
