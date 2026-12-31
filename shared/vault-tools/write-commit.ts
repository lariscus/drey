/**
 * One change of `vault_edit` / `vault_write` (ADR-0071): refuses what is refused anyway, then asks where the write
 * rule, ADR-0141's rule 3 or text from others (ADR-0152, ADR-0225) says so — never twice, never before a refusal — applies and announces.
 */
import { linkedPictures } from '../drawn-pictures';
import { canCarryReview, reviewSidecarPathFor } from '../review';
import { actsLater, patternFolders } from './acts-later';
import { currentText, type CurrentText } from './current-text';
import { keepRecord, recordsChange, type KeptRecord } from './diagram-record';
import { nobodyToAsk } from './foreign';
import type { ScopedVault } from './scope';
import { fail, NO_VAULT, refuse, type McpToolResult, type VaultWriteRule } from './types';
import { suggestChange, suggests } from './suggest';
import { ruleFor } from './write-rule';
import { noteLeft, ownNote, stepFor, type StepFor } from './steps';
import { raceSignal, refuseSidecar, WRITES_OFF, type WriteContext } from './write-context';
import { writeText, type WrittenText } from './write-text';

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
      ...(ctx.shown === undefined ? {} : { before: ctx.shown.before, after: ctx.shown.after }),
      vaultId: vault.id,
      vaultName: vault.name,
      ...(ctx.origin === 'assistant' ? { origin: 'assistant' as const } : {}),
      ...(because.creates ? { creates: true as const } : {}),
      ...(because.privateRead ? { reason: 'private-read' as const } : {}),
      ...(because.foreign.length > 0 ? { foreign: because.foreign } : {}),
    }, ctx.signal),
    ctx.signal,
  );
  return approved ? null : fail('Error: the user declined this change — nothing was written. Do not try again unless they ask.');
}

/** The reason of a suggestion made after text from others was read: the owner decides by it, so it names the sources, but no *Private* folder: it is written beside the note. */
function whyAfter(why: string | undefined, foreign: readonly string[]): string | undefined {
  return foreign.length === 0 || (why ?? '').trim() === '' ? why : `${why!.trim()}\n\n(Read before this: text from others, ${foreign.join(', ')}.)`;
}

/** The model reads it, or its next edit looks for an image that is none. */
const LINKED = ' A picture of the web was written as a plain link, for the note would fetch it from its site whenever it is opened.';

type FileNow = CurrentText | null;

/**
 * How an allowed change is made: as suggestions in the sidecar, or written (a diagram with a change record beside it, a
 * note with the text before kept as a step). `own`: a note this request made itself, as it left it.
 */
type Route = { readonly kind: 'suggest' } | { readonly kind: 'write'; readonly recorded: boolean; readonly own: boolean; readonly step: StepFor | null };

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
async function routeOf(ctx: WriteContext, vault: ScopedVault, path: string, change: { readonly file: FileNow; readonly rule: VaultWriteRule | 'live'; readonly whole: boolean }): Promise<Route | McpToolResult> {
  const { file, rule, whole } = change;
  if (file !== null && vault.id !== NO_VAULT && (await ctx.deps.vault.otherEncoding?.(path, vault.id)) === true) {
    return fail(`Error: ${path} is not UTF-8 text, and writing it would lose letters, so it cannot be changed here. Nothing was changed.`);
  }
  if (file !== null && rule !== 'live' && suggests(ctx, vault, path, true)) {
    return (await refuseSidecar(ctx, vault, path)) ?? { kind: 'suggest' };
  }
  // req-829: a review pass only ever suggests — a file that cannot carry suggestions is not written instead.
  if (ctx.suggest?.reviewer === true || ctx.onlyProposes === true) {
    return fail(`Error: ${path} cannot carry suggestions, and a review changes nothing directly — nothing was changed. Leave a comment with vault_comment_add instead.`);
  }
  if (ctx.errand !== undefined && ctx.atErrand !== true && file !== null) {
    return fail(`Error: ${path} cannot carry suggestions, and an errand writes only at its own place. Nothing was changed. Tell the user what you would have changed.`);
  }
  // req-654: a diagram is written live with a change record: the record is the owner's way back, not a dialog. With
  // writing off he is asked all the same: `commit` sees to it.
  const recorded = file !== null && rule !== 'live' && recordsChange(vault, path, true);
  const sidecar = recorded ? await refuseSidecar(ctx, vault, path) : null;
  if (sidecar !== null) {
    return sidecar;
  }
  if (vault.id === NO_VAULT && file?.open !== true) {
    return fail(`Error: ${path} is not open in the editor any more — nothing was changed.`);
  }
  if (ctx.steps !== undefined && file !== null && rule !== 'live' && whole && ctx.given?.knows(vault.id, path, file) !== true) {
    return fail(`Error: you have not seen all of ${path} as it is now, and overwriting it would lose what you did not see, so nothing was written. Read it with vault_read first, or change only the passage with vault_edit.`);
  }
  const step = file === null || rule === 'live' || recorded ? null : stepFor(ctx, vault, path);
  if (ctx.atErrand === true && step === null) {
    return fail(`Error: the text before the change to ${path} cannot be kept, so nothing was written. Tell the user.`);
  }
  const own = file !== null && rule !== 'live' && ownNote(ctx, vault, path, file.text);
  // After text from others the owner reads what became of the note he agreed to, and can take it back.
  return { kind: 'write', recorded, own, step: own && ctx.scope.foreignSources.length === 0 ? null : step };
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

/**
 * ADR-0225: whether text from others makes a write a question. A change of a note that is there is none where a request of
 * the owner's makes it and the text before is kept: he sees it and takes it back. A new file, a file that acts later and
 * a write without a way back are.
 */
async function foreignAsks(ctx: WriteContext, vault: ScopedVault, path: string, seen: { readonly exists: boolean; readonly wayBack: boolean }): Promise<boolean> {
  if (ctx.scope.foreignSources.length === 0 || ctx.atErrand === true || ctx.agreed === true) {
    return false;
  }
  return !seen.exists || !seen.wayBack || ctx.steps === undefined || ctx.rule === 'off' || (await actsLater(ctx.deps.vault, vault.id, path, patternFolders(ctx.deps)));
}

/** What the model reads when the change is not in the note, or may not be; null when it is. */
function refusalOf(path: string, outcome: WrittenText): McpToolResult | null {
  switch (outcome) {
    case 'refused':
      return fail(`Error: ${path} is open in the editor and the change could not be applied there, so nothing was changed. Read the file again and retry once.`);
    case 'undone':
      return fail(`Error: the change to ${path} was made in its open tab, but when it was saved the version on disk was kept instead, so the note does not hold it. Do not try again unless the user asks.`);
    case 'unanswered':
      return fail(`Error: the editor did not confirm the change to ${path} in time, so it is not known whether its open tab holds it (a question about saving it may still be open there). Read the file again before you do anything else with it.`);
    case 'changed':
      return fail(`Error: ${path} changed on disk since you read it, so nothing was written. Read it again with vault_read, then make your change.`);
    default:
      return null;
  }
}

/** One write that may happen now: how the file reads, what it becomes, and the step it is kept in. */
interface Writing {
  readonly path: string;
  readonly file: FileNow;
  readonly after: string;
  readonly live: boolean;
  readonly step: StepFor | null;
  /** A diagram: the version before goes into its change record. */
  readonly recorded: boolean;
}

/** What {@link apply} answers: the note to add to the tool's result, and the step or the record the change is kept in. */
interface Applied {
  readonly note: string;
  readonly step?: string;
  readonly record?: string;
}

/** The text before, kept in a step. */
interface KeptStep {
  readonly stepId: string;
  drop(): Promise<void>;
}

/** The text before, wherever it is kept; null: nowhere. */
async function keepBefore(ctx: WriteContext, vault: ScopedVault, writing: Writing): Promise<KeptStep | KeptRecord | McpToolResult | null> {
  const { path, file, after, step } = writing;
  if (writing.recorded) {
    return keepRecord(ctx, vault, { path, before: file?.text ?? '', after });
  }
  return step === null ? null : keepStep(ctx, vault, writing, step);
}

/** Keeps the text before, then writes the change through its open tab or the vault manager. */
async function apply(ctx: WriteContext, vault: ScopedVault, writing: Writing): Promise<McpToolResult | Applied> {
  const { path, file, after, live } = writing;
  const at = { vaultId: vault.id, path };
  const kept = await keepBefore(ctx, vault, writing);
  if (kept !== null && 'content' in kept) {
    return kept;
  }
  // A tab that was never saved stays unsaved: saving it is the user's choice of a place. A change he asked for joins
  // typing he has not saved, and does not save that for him.
  const save = !live && vault.id !== NO_VAULT && !(ctx.steps !== undefined && file?.dirty === true);
  let outcome: WrittenText;
  try {
    outcome = await writeText(ctx.deps, { ...at, file, after, origin: ctx.origin, save, reveal: save && ctx.steps === undefined });
  } catch (error) {
    await kept?.drop();
    throw error;
  }
  const refused = refusalOf(path, outcome);
  if (refused !== null) {
    // Without an answer the tab may hold the change after all: then the text before must stay.
    await (outcome === 'unanswered' ? undefined : kept?.drop());
    return refused;
  }
  const unsaved = !live && vault.id !== NO_VAULT && outcome === 'unsaved';
  const note = unsaved ? ' The change is in the open editor tab and not saved yet.' : '';
  if (kept !== null && 'record' in kept) {
    return { note: note + kept.note, record: kept.record };
  }
  if (kept === null) {
    return { note };
  }
  ctx.deps.steps?.written(at);
  return { note, step: kept.stepId };
}

/** Records the step; null: a program's write goes on without one. A change he asked for is not written when the text before cannot be kept. */
async function keepStep(ctx: WriteContext, vault: ScopedVault, writing: Writing, step: StepFor): Promise<KeptStep | McpToolResult | null> {
  const { path, file, after } = writing;
  try {
    return await step.keeper.record({ vaultId: vault.id, path }, { request: step.request, origin: ctx.origin, at: Date.now(), before: file?.text ?? '', after });
  } catch {
    return step.required ? fail(`Error: the text before the change to ${path} could not be kept, so nothing was written. Tell the user.`) : null;
  }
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
  wanted: string,
  mode: 'overwrite' | 'append',
  wholeFile = false,
  why?: string,
): Promise<McpToolResult | string> {
  let file = read;
  const before = file?.text ?? '';
  const allowed = ctx.origin === 'assistant' && canCarryReview(path) ? linkedPictures(before, wanted) : { text: wanted };
  if ('refused' in allowed) {
    return fail(`Error: nothing was written into ${path}: ${allowed.refused}`);
  }
  const after = allowed.text;
  const linked = after === wanted ? '' : LINKED;
  const rule = ruleFor(ctx, vault, path);
  if (rule === 'off') {
    return fail(WRITES_OFF);
  }
  const seen = rule === 'live' ? ctx.scope.file(vault.id, path)?.liveSeen : undefined;
  const stale = staleRefusal(seen, file, path, mode === 'overwrite' && wholeFile);
  const route = stale ?? (await routeOf(ctx, vault, path, { file, rule, whole: mode === 'overwrite' && wholeFile }));
  if ('content' in route) {
    return route;
  }
  const asked = await privateAsks(ctx, vault, path, route);
  // The record of a diagram and the step of a request are the owner's way back, not a dialog, and to a note this request
  // made he agreed when it was made; a program from outside asks as ever.
  const wayBack = route.kind === 'write' && ((route.recorded && ctx.suggest !== undefined) || route.own || route.step?.required === true);
  const unasked = route.kind === 'suggest' || (wayBack && ctx.rule !== 'off');
  // A suggestion changes nothing until he accepts it, so it is the question itself, and says what was read with its reason.
  // ADR-0176: the place of an errand is not asked: he pressed it. Of what else its run does, a new note is asked every time.
  const foreign = ctx.atErrand === true ? [] : ctx.scope.foreignSources;
  const creates = ctx.errand !== undefined && file === null;
  const agreed = ctx.agreed === true;
  const fromOthers = route.kind === 'write' && (await foreignAsks(ctx, vault, path, { exists: file !== null, wayBack }));
  if (asked || creates || fromOthers || (rule === 'confirm' && !unasked && !agreed)) {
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
    const waits = await suggestChange(ctx, vault, { path, before, after, why: whyAfter(why, ctx.scope.sourcesForFile) });
    return typeof waits === 'string' ? waits + linked : waits;
  }
  const done = await apply(ctx, vault, { path, file, after, live: rule === 'live', step: route.step, recorded: route.recorded });
  if ('content' in done) {
    return done;
  }
  if (foreign.length > 0) {
    await ctx.deps.wroteAfterForeign?.({ vaultId: vault.id, path }, foreign);
  }
  if (route.own) {
    noteLeft(ctx, vault.id, path, after);
  }
  if (file === null || (mode === 'overwrite' && wholeFile)) {
    ctx.given?.whole(vault.id, path, after);
  } else {
    ctx.given?.changed(vault.id, path, before, after);
  }
  if (seen !== undefined && (file === null || file.text === seen.text)) {
    seen.text = after;
  }
  const drawn = done.record === undefined || ctx.shown?.places === undefined ? {} : { record: done.record, places: ctx.shown.places };
  ctx.onChange?.({ vaultId: vault.id, path, before, after, ...(done.step === undefined ? drawn : { step: done.step }) });
  return done.note + linked;
}
