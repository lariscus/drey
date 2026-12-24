/**
 * One change of `vault_edit` / `vault_write` (ADR-0071): refuses what is refused anyway, then asks where the write
 * rule, ADR-0141's rule 3 or text from others (ADR-0152) says so — never twice, never before a refusal — applies and announces.
 */
import { reviewSidecarPathFor } from '../review';
import type { OpenTabOutcome } from '../change-in-tab';
import { NoteChangedError } from '../note-changed';
import { currentText, type CurrentText } from './current-text';
import { nobodyToAsk } from './foreign';
import type { ScopedVault } from './scope';
import { fail, NO_VAULT, refuse, type McpToolResult, type VaultWriteRule } from './types';
import { recordChange, recordsChange, suggestChange, suggests } from './suggest';
import { raceSignal, refuseSidecar, WRITES_OFF, type WriteContext } from './write-context';

/**
 * How a change to this file is made: `live` puts it into the open tab at
 * once, unasked and unsaved (ADR-0049); a file the call carries in its
 * scope by itself (the attached note) is never refused — a rule of `off`
 * asks first instead, a diagram with its change record included (ADR-0124).
 */
export function ruleFor(ctx: WriteContext, vault: ScopedVault, path: string): VaultWriteRule | 'live' {
  const own = ctx.scope.file(vault.id, path);
  if (own?.live === true) {
    return 'live';
  }
  return own !== undefined && ctx.rule === 'off' ? 'confirm' : ctx.rule;
}

/** The owner's confirm of one change; null when he approved, the refusal the model reads when he declined. */
async function confirmChange(
  ctx: WriteContext,
  vault: ScopedVault,
  change: { readonly path: string; readonly before: string; readonly after: string; readonly mode: 'overwrite' | 'append' },
  because: { readonly privateRead: boolean; readonly foreign: readonly string[]; readonly creates: boolean },
): Promise<McpToolResult | null> {
  if (because.foreign.length > 0 && ctx.deps.mayAsk?.() === false) {
    return refuse(nobodyToAsk(because.foreign));
  }
  const approved = await raceSignal(
    ctx.deps.confirmWrite({
      ...change,
      vaultId: vault.id,
      vaultName: vault.name,
      ...(ctx.origin === 'assistant' ? { origin: 'assistant' as const } : {}),
      ...(because.creates ? { creates: true as const } : {}),
      ...(because.privateRead ? { reason: 'private-read' as const } : {}),
      ...(because.foreign.length > 0 ? { foreign: because.foreign } : {}),
    }),
    ctx.signal,
  );
  return approved ? null : fail('Error: the user declined this change — nothing was written. Do not try again unless they ask.');
}

/** The reason of a suggestion made after text from others was read: the owner decides by it, so it names the sources, but no *Private* folder: it is written beside the note. */
function whyAfter(why: string | undefined, foreign: readonly string[]): string | undefined {
  return foreign.length === 0 || (why ?? '').trim() === '' ? why : `${why!.trim()}\n\n(Read before this: text from others, ${foreign.join(', ')}.)`;
}

type FileNow = CurrentText | null;

/** How an allowed change is made: as suggestions in the sidecar, or written (with a change record beside it). */
type Route = { readonly kind: 'suggest' } | { readonly kind: 'write'; readonly recorded: boolean };

/**
 * Live edit, the model's view of the note (req-310): the lock begins with the turn's first write, so the owner may
 * have typed before it. An exact replace only touches its own text and misses loudly; a whole-file overwrite built
 * on an older text would drop his keystrokes unseen.
 */
function staleRefusal(seen: { text: string } | undefined, file: FileNow, path: string, whole: boolean): McpToolResult | null {
  if (seen === undefined || file === null || !whole || file.text === seen.text) {
    return null;
  }
  seen.text = file.text;
  return fail(`Error: ${path} was changed by the user since you last read it — nothing was written. Read it again with vault_read and write once more, keeping their changes.`);
}

/** The route of a change, or the refusal that stops it before anyone is asked. */
async function routeOf(ctx: WriteContext, vault: ScopedVault, path: string, file: FileNow, rule: VaultWriteRule | 'live'): Promise<Route | McpToolResult> {
  if (file !== null && vault.id !== NO_VAULT && (await ctx.deps.vault.otherEncoding?.(path, vault.id)) === true) {
    return fail(`Error: ${path} is not UTF-8 text, and writing it would lose letters, so it cannot be changed here. Nothing was changed.`);
  }
  if (file !== null && rule !== 'live' && suggests(ctx, vault, path, true)) {
    return (await refuseSidecar(ctx, vault, path)) ?? { kind: 'suggest' };
  }
  // req-829: a review pass only ever suggests — a file that cannot carry suggestions is not written instead.
  if (ctx.suggest?.reviewer === true) {
    return fail(`Error: ${path} cannot carry suggestions, and a review changes nothing directly — nothing was changed. Leave a comment with vault_comment_add instead.`);
  }
  // req-654: a diagram is written live with a change record: the record is the owner's way back, not a dialog. With
  // writing off he is asked all the same: `commit` sees to it.
  const recorded = file !== null && rule !== 'live' && recordsChange(ctx, vault, path, true);
  const sidecar = recorded ? await refuseSidecar(ctx, vault, path) : null;
  if (sidecar !== null) {
    return sidecar;
  }
  if (vault.id === NO_VAULT && file?.open !== true) {
    return fail(`Error: ${path} is not open in the editor any more — nothing was changed.`);
  }
  return { kind: 'write', recorded };
}

/**
 * ADR-0141 rule 3: whether a conversation that read *Private* must ask — where the note lands and, for suggestions or
 * a change record, where its sidecar lands (a note linked into *Private* still has its sidecar by its own name).
 */
async function privateAsks(ctx: WriteContext, vault: ScopedVault, path: string, route: Route): Promise<boolean> {
  if (await ctx.scope.writeAsks(vault.id, path)) {
    return true;
  }
  const sidecar = route.kind === 'suggest' || route.recorded;
  return sidecar && (await ctx.scope.writeAsks(vault.id, reviewSidecarPathFor(path)));
}

/** What the model reads when the open tab does not hold the change, or may not; null when it does. */
function tabRefusal(path: string, outcome: OpenTabOutcome): McpToolResult | null {
  switch (outcome) {
    case 'refused':
      return fail(`Error: ${path} is open in the editor and the change could not be applied there, so nothing was changed. Read the file again and retry once.`);
    case 'undone':
      return fail(`Error: the change to ${path} was made in its open tab, but when it was saved the version on disk was kept instead, so the note does not hold it. Do not try again unless the user asks.`);
    case 'unanswered':
      return fail(`Error: the editor did not confirm the change to ${path} in time, so it is not known whether its open tab holds it (a question about saving it may still be open there). Read the file again before you do anything else with it.`);
    default:
      return null;
  }
}

/** Writes the change through its open tab or the vault manager; the note to add to the result, or the refusal. */
async function apply(ctx: WriteContext, vault: ScopedVault, path: string, file: FileNow, after: string, live: boolean): Promise<McpToolResult | string> {
  if (file?.open === true && ctx.deps.openDocs !== undefined) {
    // A tab that was never saved stays unsaved: saving it is the user's choice of a place.
    const save = !live && vault.id !== NO_VAULT;
    const outcome = await ctx.deps.openDocs.apply(vault.id, path, { before: file.text, after }, { save, origin: ctx.origin, reveal: save });
    return save && outcome === 'unsaved' ? ' The change is in the open editor tab and not saved yet.' : (tabRefusal(path, outcome) ?? '');
  }
  const crlf = file?.crlf ?? false;
  // Nobody was asked, or he answered a while ago: what is on disk must still be what this change was made from.
  const base = file === null ? { mustBeNew: true } : { mustExist: true, ...(file.modifiedMs === undefined ? {} : { baseModifiedMs: file.modifiedMs }) };
  try {
    await ctx.deps.vault.writeFile(path, crlf ? after.replace(/\n/g, '\r\n') : after, vault.id, { origin: ctx.origin, ...base });
  } catch (error) {
    if (error instanceof NoteChangedError) {
      return fail(`Error: ${path} changed on disk since you read it, so nothing was written. Read it again with vault_read, then make your change.`);
    }
    throw error;
  }
  ctx.deps.announce({ vaultId: vault.id, changedPaths: [path], deletedPaths: [] });
  return '';
}

/**
 * Refuses what is refused anyway, then asks where the write rule or rule 3 says so (never twice, never before a
 * refusal), applies, announces. A string is the note to add to the result; a result is the refusal.
 */
export async function commit(
  ctx: WriteContext,
  vault: ScopedVault,
  path: string,
  read: FileNow,
  after: string,
  mode: 'overwrite' | 'append',
  wholeFile = false,
  why?: string,
): Promise<McpToolResult | string> {
  let file = read;
  const before = file?.text ?? '';
  const rule = ruleFor(ctx, vault, path);
  if (rule === 'off') {
    return fail(WRITES_OFF);
  }
  const seen = rule === 'live' ? ctx.scope.file(vault.id, path)?.liveSeen : undefined;
  const stale = staleRefusal(seen, file, path, mode === 'overwrite' && wholeFile);
  const route = stale ?? (await routeOf(ctx, vault, path, file, rule));
  if ('content' in route) {
    return route;
  }
  const asked = await privateAsks(ctx, vault, path, route);
  const unasked = route.kind === 'suggest' || (route.recorded && ctx.rule !== 'off');
  // ADR-0152: after text from others every change is asked. A suggestion changes nothing until he accepts it, so it is
  // that question itself, and says what was read with its reason.
  const foreign = ctx.scope.foreignSources;
  if (asked || (foreign.length > 0 && route.kind === 'write') || (rule === 'confirm' && !unasked)) {
    const refused = await confirmChange(ctx, vault, { path, before, after, mode }, { privateRead: asked, foreign, creates: file === null });
    if (refused !== null) {
      return refused;
    }
    // The dialog may stand for minutes: what was typed or saved meanwhile was not in the text he agreed to replace.
    const now = await currentText(ctx.deps, vault.id, path);
    if (now?.text !== file?.text) {
      return fail(`Error: ${path} changed while the user was asked, so nothing was written. Read it again with vault_read and write once more, keeping those changes.`);
    }
    file = now;
  }
  if (route.kind === 'suggest') {
    return suggestChange(ctx, vault, { path, before, after, why: whyAfter(why, ctx.scope.sourcesForFile) });
  }
  const done = await apply(ctx, vault, path, file, after, rule === 'live');
  if (typeof done !== 'string') {
    return done;
  }
  if (seen !== undefined && (file === null || file.text === seen.text)) {
    seen.text = after;
  }
  ctx.onChange?.({ vaultId: vault.id, path, before, after });
  return route.recorded ? done + (await recordChange(ctx, vault, path, before, after)) : done;
}
