/**
 * New daily notes go to the notes folder (ADR-0149), whoever writes them. A model guesses the open project's daily
 * folder, so a call that names a day there which has no note is carried out where the day's note lies.
 */
import { type DailyFolder, dailyPathFor } from '../daily';
import { currentText } from './current-text';
import { decideAccess, isClosed } from './access';
import type { ToolScope } from './scope';
import { refuse, type McpToolDef, type McpToolResult, type VaultToolDeps } from './types';

/** What the host knows of the notes folder. */
export interface DayNotes {
  /** Where new daily notes go; null: no notes folder is chosen. */
  home(): DailyFolder | null;
  /** The place a new note of a day has instead of this one; null: it may be made here, or it is no day's note. */
  elsewhere(at: { readonly vaultId: string; readonly path: string }): { readonly vaultId: string; readonly path: string } | null;
}

type Args = Record<string, unknown>;

const MAKES = new Set(['vault_write']);
const READS = new Set(['vault_read']);
const PLACED = new Set([...MAKES, ...READS, 'vault_edit', 'vault_propose']);

const OUT_OF_REACH =
  'Error: new daily notes are not kept in this folder but in a notes folder that you may not write to in this conversation. Nothing was written: tell the user.';

/** Runs `run` with the arguments of the call, or with the place of the day's note in them and a word on it in the result. */
export async function atDayNote(deps: VaultToolDeps, scope: ToolScope, call: { readonly name: string; readonly args: Args }, run: (args: Args) => Promise<McpToolResult>): Promise<McpToolResult> {
  const { name, args } = call;
  const place = PLACED.has(name) ? await elsewhere(deps, scope, call) : null;
  if (place === null) {
    return run(args);
  }
  const isOpen = scope.inScope.some(({ id }) => id === place.vaultId) && (await refusal(scope, name, place)) === null;
  if (!isOpen) {
    return MAKES.has(name) ? refuse(OUT_OF_REACH) : run(args);
  }
  const result = await run({ ...args, path: place.path, vault: place.vaultId });
  return { ...result, content: [...result.content, { type: 'text', text: `(Daily notes are kept in the notes folder: this is about ${place.vaultId}:${place.path}.)` }] };
}

const refusal = (scope: ToolScope, name: string, at: { readonly vaultId: string; readonly path: string }): Promise<string | null> =>
  READS.has(name) ? scope.readRefusal(at.vaultId, at.path, false) : scope.writeRefusal(at.vaultId, at.path);

/** The place of the day's note, when the call names a day of a project that has no note there. */
async function elsewhere(deps: VaultToolDeps, scope: ToolScope, { name, args }: { readonly name: string; readonly args: Args }): Promise<{ vaultId: string; path: string } | null> {
  const located = scope.locate(args['path'], args['vault']);
  if (deps.dayNotes === undefined || 'error' in located) {
    return null;
  }
  const at = { vaultId: located.vault.id, path: located.path };
  const place = deps.dayNotes.elsewhere(at);
  if (place === null || scope.file(at.vaultId, at.path) !== undefined || (await refusal(scope, name, at)) !== null) {
    return null;
  }
  // A note that cannot be read is there.
  const isThere = await currentText(deps, at.vaultId, at.path).then((text) => text !== null, () => true);
  return isThere ? null : place;
}

/** `vault_write` as a caller reads it that may write into the notes folder: with the place of the daily notes. */
export function withDayNotes(tool: McpToolDef, dayNotes: DayNotes | undefined, scope: ToolScope): McpToolDef {
  const home = tool.name === 'vault_write' ? (dayNotes?.home() ?? null) : null;
  if (home === null || !scope.inScope.some(({ id }) => id === home.vaultId)) {
    return tool;
  }
  const isShut = isClosed(decideAccess(scope.access, home.vaultId, dailyPathFor('2026-01-01', home.dir)));
  return isShut ? tool : { ...tool, description: `${tool.description} Daily notes go to vault "${home.vaultId}": ${home.dir}/<year>/<month>/<YYYY-MM-DD>.md.` };
}
