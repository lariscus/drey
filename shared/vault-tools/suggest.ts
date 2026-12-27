/**
 * A change by the built-in Assistant to an existing Markdown note becomes a
 * change that waits, not a write (ADR-0113, req-404): the call carries a
 * {@link SuggestSession}; `commit` hands such a change here. The note stays
 * as it is. Since req-830 **one `vault_edit` call
 * is one change**: its places are one suggestion whose text is the call's
 * `why` — required, the owner decides on it. Within one ask the model edits
 * on (a second edit builds on the first), and the ask's changes follow their
 * text (R4 of `writeChange`).
 */
import {
  canCarryReview,
  canRecordChange,
  lineAt,
  lineStarts,
  placesOf,
  proposeTrackedChanges,
  reanchor,
  recordDiagramChange,
  sectionAt,
  suggestionsInTheWay,
  writeChange,
  type ChangeWrite,
  type Held,
  type MrsfComment,
  type MrsfSidecar,
  type ProposedChange,
  type Superseded,
} from '../review';
import { canChangeComments, changeComments } from './comment-write';
import { currentText, type CurrentText } from './current-text';
import type { ScopedVault } from './scope';
import { fail, NO_VAULT, plural, type McpToolResult, type SuggestSession } from './types';
import type { WriteContext } from './write-context';

const keyOf = (vaultId: string, path: string): string => `${vaultId}\n${path}`;

/** A new session for one ask: replies and suggestions signed `author`. */
export function suggestSession(author: string, reviewer = false): SuggestSession {
  return { author, ...(reviewer ? { reviewer: true } : {}), drafts: new Map(), ids: new Map() };
}

/**
 * The text a proposal of this session builds on: its own proposal so far, else the note. Once the note changed, by an
 * edit he ordered or by his typing, the draft is over: a proposal made from it would hold the way back of that change.
 * What the session proposed until then goes on waiting; what follows is a change of its own.
 */
export function draftOf(ctx: WriteContext, vaultId: string, path: string, now: string): string | undefined {
  const [session, key] = [ctx.steps === undefined ? ctx.suggest : undefined, keyOf(vaultId, path)];
  const draft = session?.drafts.get(key);
  if (session !== undefined && draft !== undefined && draft.note !== now) {
    session.drafts.delete(key);
    session.ids.delete(key);
    return undefined;
  }
  return draft?.text;
}

/** Whether a change to this file becomes suggestions: an existing Markdown note in a vault, in a call that suggests and does not write at once. */
export function suggests(ctx: WriteContext, vault: ScopedVault, path: string, exists: boolean): boolean {
  return (
    ctx.suggest !== undefined &&
    ctx.steps === undefined &&
    exists &&
    vault.id !== NO_VAULT &&
    canCarryReview(path) &&
    canChangeComments(ctx.deps)
  );
}

/**
 * req-830: a change waits with its reason — the owner decides on it. A call without one is refused, and
 * nothing is written; the model calls again with it (ADR-0071).
 */
export const WHY_REQUIRED =
  'Error: say why — the owner decides on a change by its reason. Call again with "why": which part of the note it is about, what is wrong or missing, why it matters, and what your wording changes. Nothing was suggested.';

/** The change `id` waits in, for the tool's answer: one place names its section, several name their count and sections. */
function whereItWaits(sidecar: MrsfSidecar, note: string, id: string): string {
  const sections = [
    ...new Set(
      placesOf(sidecar.find(id)!).flatMap((place) => {
        const at = reanchor(note, place);
        return at.from === undefined ? [] : [sectionAt(note, lineAt(lineStarts(note), at.from)).heading];
      }),
    ),
  ];
  const named = sections.map((section) => (section === '' ? 'the top' : `"${section}"`)).join(', ');
  const places = placesOf(sidecar.find(id)!).length;
  return places === 1 ? `one change at ${named}` : `one change in ${places} places (${named})`;
}

/** One proposing call: the note's path, its text the change was made from, the new text and the reason. */
export interface ProposingCall {
  readonly path: string;
  readonly before: string;
  readonly after: string;
  readonly why?: string | undefined;
}

/** Writes the call's change (req-830); the string is the tail of the tool's answer. `why` is required. */
export async function suggestChange(ctx: WriteContext, vault: ScopedVault, call: ProposingCall): Promise<McpToolResult | string> {
  const { path, after } = call;
  const reason = call.why?.trim() ?? '';
  if (reason === '') {
    return fail(WHY_REQUIRED);
  }
  const session = ctx.suggest!;
  const note = await currentText(ctx.deps, vault.id, path);
  if (note === null) {
    return fail(`Error: there is no file "${path}" in ${vault.name} any more — nothing was suggested.`);
  }
  if (note.text !== call.before) {
    // A change made from the older text would propose to take back what was typed since.
    return fail(`Error: ${path} changed since you read it, so nothing was suggested. Read it again with vault_read, then make your change.`);
  }
  const places = proposeTrackedChanges(note.text, after);
  const written: { ids: Set<string> | null } = { ids: null };
  const answer = await changeComments(ctx.deps, vault, path, (sidecar) => {
    const made = proposeInto(sidecar, { session, before: session.ids.get(keyOf(vault.id, path)), note, places, reason });
    if (!('answer' in made)) {
      return made;
    }
    written.ids = made.ids;
    return made.answer;
  });
  // The ask builds on this change only once it is in the file.
  if (typeof answer === 'string' && written.ids !== null) {
    session.ids.set(keyOf(vault.id, path), written.ids);
    session.drafts.set(keyOf(vault.id, path), { note: note.text, text: after });
  }
  return answer;
}

/** What one proposing call puts into a comment file. */
interface Proposal {
  readonly session: SuggestSession;
  /** The changes this ask wrote so far. */
  readonly before: ReadonlySet<string> | undefined;
  readonly note: CurrentText;
  readonly places: readonly ProposedChange[];
  readonly reason: string;
}

/** Puts the proposal into `sidecar`: the ask's changes afterwards and the answer, or the refusal. */
function proposeInto(sidecar: MrsfSidecar, proposal: Proposal): { readonly ids: Set<string>; readonly answer: string } | McpToolResult {
  const { session, before, note, places, reason } = proposal;
  // D-279: the open changes are placed from where the note's tab holds them.
  const editor = note.changes === undefined ? {} : { editor: note.changes };
  if (session.reviewer === true) {
    const inTheWay = suggestionsInTheWay(sidecar, note.text, places, { author: session.author, ...editor });
    if (inTheWay.length > 0) {
      return fail(inTheWayError(inTheWay));
    }
  }
  // req-830: one call is one change, with its reason; the ask's changes follow their text.
  const written = writeChange(sidecar, note.text, places, { author: session.author, why: reason, ask: before, ...editor });
  if (written.refusedBy.length > 0) {
    return fail(foreignSuggestionError(written.refusedBy));
  }
  if (written.heldBy.length > 0) {
    return fail(otherAuthorError(written.heldBy[0]!));
  }
  const left = new Set([...written.gone, ...written.superseded.map((s) => s.id)]);
  const ids = new Set([...(before ?? []), ...(written.id !== null ? [written.id] : [])].filter((id) => !left.has(id)));
  return { ids, answer: changeAnswer(sidecar, note.text, written) };
}

/** The tail of the tool's answer for a change the store wrote (req-830), or for a call that changed nothing. */
function changeAnswer(sidecar: MrsfSidecar, note: string, written: ChangeWrite): string {
  if (written.id === null) {
    return written.takenBack > 0
      ? ` It matches the note as it is: nothing new waits for the owner, and ${plural(written.takenBack, 'place')} of your earlier changes went with it.`
      : ' It matches the note as it is: nothing new waits for the owner.';
  }
  const waits = whereItWaits(sidecar, note, written.id);
  const thread = written.superseded.length > 0 || written.takenBack > 0 ? ` (thread ${written.id})` : '';
  return (
    ` It is not written into the note: it waits as ${waits}${thread} for the owner to accept, reject or answer in one click.` +
    takenBackSentence(sidecar, written) +
    supersededSentence(written.superseded, written.reasonsKept)
  );
}

/** req-975: the earlier change `id` replaced on the same passage gave its reason to the new one. */
const keptSentence = (reasonsKept: readonly string[], id: string): string =>
  reasonsKept.includes(id) ? ' Its reason is kept in your new change.' : '';

/**
 * R4 inside one ask: her earlier changes of this ask that lost a place to this call, so the model does not believe
 * they still stand as written. Empty when none did. Plain writing: the model reads it.
 */
function takenBackSentence(sidecar: MrsfSidecar, written: ChangeWrite): string {
  const gone = written.gone.map((id) => ` Your earlier change of this ask in thread ${id} is taken back: none of it waits any more.${keptSentence(written.reasonsKept, id)}`);
  const shrunk = written.shrunk.map((id) => {
    const left = placesOf(sidecar.find(id)!).length;
    return ` Your earlier change of this ask in thread ${id} lost the place this call changed and keeps only ${left === 1 ? 'its other place' : `its other ${left} places`}.`;
  });
  return [...gone, ...shrunk].join('');
}

/**
 * D-286: her open changes this call met, each superseded whole. The owner sees them under *Show resolved*; their
 * places the call did not touch are no longer proposed, and the answer says so, so the model can propose them again.
 * Empty when there are none. Plain writing: the model reads it.
 */
function supersededSentence(superseded: readonly Superseded[], reasonsKept: readonly string[]): string {
  return superseded
    .map((s) => {
      const rest =
        s.untouched === 0
          ? ''
          : ` ${s.untouched === 1 ? 'Its other place is' : `Its other ${s.untouched} places are`} no longer proposed: propose ${s.untouched === 1 ? 'it' : 'them'} again if you still want ${s.untouched === 1 ? 'it' : 'them'}.`;
      return ` It supersedes your open change in thread ${s.id} as a whole; the owner sees that one as superseded, with its replies.${keptSentence(reasonsKept, s.id)}${rest}`;
    })
    .join('');
}

/**
 * D-286: the refusal of a call over an open change of another author (a reviewer's, or the owner's through this
 * app). Nothing is written; the model asks the owner first. Plain writing: the model reads it.
 */
function otherAuthorError(held: Held): string {
  const quote = held.passage.replace(/\s+/g, ' ').trim();
  const shown = quote.length > 80 ? `${quote.slice(0, 79)}…` : quote;
  return (
    `Error: that passage carries an open change by ${held.comment.author || 'another author'}${shown !== '' ? ` ("${shown}")` : ''}. Nothing was suggested. ` +
    'Ask the owner first, in your answer or in a comment beside it, and propose there only once he agrees.'
  );
}

/** D-280: the refusal of a call over an open suggestion Drey's store did not write (another tool's, or by hand). */
function foreignSuggestionError(standing: readonly MrsfComment[]): string {
  const quote = (standing[0]!.selected_text ?? '').replace(/\s+/g, ' ').trim();
  const shown = quote.length > 80 ? `${quote.slice(0, 79)}…` : quote;
  return (
    `Error: that passage carries an open suggestion this app did not write${shown !== '' ? ` ("${shown}")` : ''} — nothing was suggested. ` +
    'Leave that text as it is: propose only outside it, or ask the owner in a comment with vault_comment_add.'
  );
}

/** req-829: the refusal of a review pass's change over another reviewer's open suggestion. */
function inTheWayError(standing: readonly MrsfComment[]): string {
  const first = standing[0];
  const quote = (first.selected_text ?? '').replace(/\s+/g, ' ').trim();
  const shown = quote.length > 80 ? `${quote.slice(0, 79)}…` : quote;
  const who = first.author || 'another reviewer';
  return (
    `Error: that passage already carries an open suggestion by ${who}${shown !== '' ? ` ("${shown}")` : ''} — nothing was suggested. ` +
    'Do not propose against it: leave it to the owner, or open a comment beside it with vault_comment_add if you disagree.'
  );
}

/**
 * req-654: whether a change to this file is written live with a change
 * record — an existing diagram (draw.io, PlantUML) in a vault, in a
 * suggesting call. A diagram cannot carry inline marks.
 */
export function recordsChange(ctx: WriteContext, vault: ScopedVault, path: string, exists: boolean): boolean {
  return (
    ctx.suggest !== undefined &&
    exists &&
    vault.id !== NO_VAULT &&
    canRecordChange(path) &&
    canChangeComments(ctx.deps)
  );
}

/** Records a live diagram write in the diagram's sidecar; the string is the tail of the tool's answer. */
export async function recordChange(ctx: WriteContext, vault: ScopedVault, path: string, before: string, after: string): Promise<{ readonly tail: string; readonly record?: string }> {
  // The diagram is written by now: whatever goes wrong here is told beside that, never as a failed edit.
  let record = '';
  const done = await changeComments(ctx.deps, vault, path, (sidecar) => {
    record = recordDiagramChange(sidecar, { author: ctx.suggest!.author, previous: before, after });
    return ' It is written into the diagram; the owner keeps it or restores the previous version.';
  }).catch(() => null);
  return typeof done === 'string'
    ? { tail: done, record }
    : { tail: ' The change is written; its change record could not be kept (the comments file could not be written), so the owner has no card to restore the previous version from.' };
}
