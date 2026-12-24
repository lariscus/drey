/**
 * What the read point (ADR-0141) tells the model — prompt text. One module,
 * so a sentence changes here and not in a tool. A refusal never carries content: it names the folder and the next
 * step, nothing of what is in it.
 */
import type { AccessDecision } from './access';

/** A folder as the gate names it: `"journal/" in Notes`, or the top level of the vault when the path lies there. */
export function gatedPlace(vaultName: string, folder: string): string {
  return folder === '' ? `the top level of "${vaultName}"` : `"${folder}/" in "${vaultName}"`;
}

/** The refusal of a path the read point stops; null for an open one. */
export function accessRefusal(decision: AccessDecision, place: string): string | null {
  if (decision === 'none') {
    return `Error: ${place} is denied for you. Do not read it and do not ask for it.`;
  }
  if (decision === 'local') {
    return `Error: ${place} is private: only a model trusted with private folders reads it, and you are not one. Do not read it and do not ask for it.`;
  }
  return null;
}

/**
 * Whether a result head is the read point's refusal of a folder rather than a failure: the transcript draws such a
 * call as a locked row, not a red one. Matches the head as {@link accessRefusal} writes it, and the older heads a
 * stored transcript still holds.
 */
export function isAccessRefusal(head: string): boolean {
  return /^Error: (the top level of "[^"]*"|"[^"]*" in "[^"]*") is (denied for you\.|not allowed for you yet\.|local only:|private:)/.test(head);
}

/** Thrown by a host whose disk keeps a change out of a folder (a *Read only* one, one of its own). */
export class FolderRuleError extends Error {
  static readonly NAME = 'FolderRuleError';

  constructor(message: string) {
    super(message);
    this.name = FolderRuleError.NAME;
  }
}

/** Whether `error` is a {@link FolderRuleError}, by its name: the engine and Drey each bundle this module. */
export function isFolderRuleError(error: unknown): error is FolderRuleError {
  return error instanceof Error && error.name === FolderRuleError.NAME;
}

/** The refusal of a read whose place cannot be told: a link that leads nowhere, or one the disk does not follow. */
export function placeUnreadable(path: string): string {
  return `Error: where ${path} really lies could not be checked, so it is not read.`;
}

/** The refusal of a change to one of the app's own folders. */
export function protectedRefusal(path: string): string {
  return `Error: ${path} belongs to the app (chat notes and drafts) and cannot be changed with this tool.`;
}

/** req-581: the refusal of a change to a file that changes only through its owner's confirmation. */
export function readOnlyRefusal(path: string): string {
  return `Error: ${path} cannot be changed, moved or deleted with a tool: it changes only through a card the owner confirms. Nothing was changed. Tell the user what you would have added instead.`;
}

/** A path that climbs with `..` while the gate is on: refused, since a tool call has no need of it. */
export function climbRefusal(path: string): string {
  return `Error: "${path}" climbs with "..". Give the path from the vault's root, e.g. notes/topic.md.`;
}

/** The line a listing or a search ends with when the read point held folders back: named, never opened. */
export function gatedLines(excluded: readonly string[]): string[] {
  return excluded.length === 0 ? [] : [`Denied — do not read, do not ask: ${excluded.join(', ')}`];
}

/**
 * The standing block *Your reach*: her reach in two groups, names only — no file — so a system message stays the
 * same across the turns of a conversation. Null when there is nothing to name.
 */
export function reachBlock(reach: { readonly released: readonly string[]; readonly excluded: readonly string[] }): string | null {
  const none = '(none)';
  if (reach.released.length + reach.excluded.length === 0) {
    return null;
  }
  return [
    '## Your reach',
    `Allowed — read without asking: ${reach.released.join(', ') || none}`,
    `Denied — do not read, do not ask: ${reach.excluded.join(', ') || none}`,
    'A folder not named here takes the rule of the folder it lies in. The vault tools refuse what is denied.',
  ].join('\n');
}

/** ADR-0141: the refusal of a hand-over to agents from a conversation that read *Private* — to the model. */
export const HAND_OVER_BOUND =
  'Error: nothing is handed over to agents from this conversation: it read a folder on the Private list, and they may not read private folders. Tell the user what you would have built instead.';
