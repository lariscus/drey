/**
 * `vault_comments`, `vault_comment_add` (req-582), `vault_comment_reply`,
 * `vault_comment_resolve` (ADR-0113, req-403): a note's MRSF review sidecar for the model. The
 * threads are placed against the note as the user sees it right now (its
 * tab's buffer when open), so a line number in the answer points at the
 * text the model will read. A new thread, a reply or a resolve changes the sidecar only,
 * never the note; it is signed with the caller's name. A reply needs only
 * the call's reach, not a write grant: it never changes a note (owner,
 * 2026-11-20 — a 1:1 may answer comments, ADR-0093 R1 amended). A folder
 * that is Read only takes no comment either: the host's disk refuses it.
 */
import {
  buildThreads,
  type ChangePlace,
  canCarryReview,
  lineAt,
  lineStarts,
  MrsfComment,
  MrsfSidecar,
  mrsfTimestamp,
  newCommentId,
  placesOf,
  reanchor,
  reviewSidecarPathFor,
  ReviewThread,
  wordingsOf,
} from '../review';
import { changeComments } from './comment-write';
import { reopenRefusal, resolveRefusal, type SettleCall } from './comment-settle';
import { currentText } from './current-text';
import { nobodyToAsk } from './foreign';
import { oneLine } from './quote';
import type { ScopedVault, ToolScope } from './scope';
import { fail, McpToolResult, NO_VAULT, ok, plural, refuse, VaultCallOptions, VaultToolDeps, VaultWriteGrant } from './types';
import { raceSignal } from './write-context';

/** What a comment call needs beyond the tool deps. */
export interface CommentCall {
  readonly deps: VaultToolDeps;
  readonly scope: ToolScope;
  /** The name a reply is signed with (ADR-0113: the persona's, "Pia" for the built-in one, req-582). */
  readonly author: string;
  readonly grant?: VaultWriteGrant;
  readonly origin?: VaultCallOptions['origin'];
  readonly signal?: AbortSignal;
}

export type Located = { vault: ScopedVault; path: string; sidecar: MrsfSidecar | null };

/** D-274: a change to a note's comments writes its sidecar — judged where the sidecar would land, as every write. */
export async function locateForChange(call: CommentCall, args: Record<string, unknown>): Promise<Located | McpToolResult> {
  const found = await locateNote(call, args);
  if ('content' in found) {
    return found;
  }
  const refused = await call.scope.writeRefusal(found.vault.id, reviewSidecarPathFor(found.path));
  return refused === null ? found : refuse(refused);
}

/**
 * ADR-0141 rule 3, asked after every refusal: in a conversation that read *Private*, a sidecar outside it is written
 * only once the owner approved; so is every one after text from others was read (ADR-0152). Null: it may be written.
 */
export async function askedRefusal(call: CommentCall, found: Located, tool: string, args: Record<string, unknown>): Promise<McpToolResult | null> {
  const privateRead = await call.scope.writeAsks(found.vault.id, reviewSidecarPathFor(found.path));
  return askedToComment(call, { tool, args: { ...args, path: found.path, vault: found.vault.name }, privateRead });
}

/** The question itself, for a comment of any store: null when none is needed or the owner agreed. */
export async function askedToComment(
  call: CommentCall,
  action: { readonly tool: string; readonly args: Record<string, unknown>; readonly privateRead: boolean },
): Promise<McpToolResult | null> {
  const foreign = call.scope.foreignSources;
  const { tool, args, privateRead } = action;
  if (!privateRead && foreign.length === 0) {
    return null;
  }
  if (foreign.length > 0 && call.deps.mayAsk?.() === false) {
    return refuse(nobodyToAsk(foreign));
  }
  const why = { ...(privateRead ? { reason: 'private-read' as const } : {}), ...(foreign.length > 0 ? { foreign } : {}) };
  const approved = await raceSignal(call.deps.approve({ tool, args, ...why }, call.signal), call.signal);
  return approved ? null : fail('Error: the user declined this comment change — nothing was written. Do not try again unless they ask.');
}

async function locateNote(call: CommentCall, args: Record<string, unknown>): Promise<Located | McpToolResult> {
  const located = call.scope.locate(args['path'], args['vault']);
  if ('error' in located) {
    return fail(located.error);
  }
  const { vault, path } = located;
  const refused = await call.scope.readRefusal(vault.id, path);
  if (refused !== null) {
    return refuse(refused);
  }
  const reader = call.deps.vault.readReviewSidecar;
  if (!canCarryReview(path) || vault.id === NO_VAULT) {
    return fail(`Error: ${path} cannot carry comments — only saved Markdown notes in a vault do.`);
  }
  if (reader === undefined) {
    return fail('Error: comments are not available here.');
  }
  // The comment file may be a link of its own.
  const closed = await call.scope.readRefusal(vault.id, reviewSidecarPathFor(path));
  if (closed !== null) {
    return refuse(closed);
  }
  const text = await reader.call(call.deps.vault, path, vault.id);
  // Judged again: the way to the file may have become a link after the first look.
  const moved = await call.scope.readRefusal(vault.id, reviewSidecarPathFor(path));
  if (moved !== null) {
    return refuse(moved);
  }
  if (text === null) {
    return { vault, path, sidecar: null };
  }
  const read = MrsfSidecar.parse(text);
  if (!read.ok) {
    return fail(
      read.reason === 'version'
        ? `Error: the comments on ${path} use MRSF ${read.version}, which this app cannot read; they are left as they are.`
        : `Error: the comments file of ${path} cannot be read (${read.detail}); it is left as it is.`,
    );
  }
  return { vault, path, sidecar: read.sidecar };
}

function placeOf(thread: ReviewThread, note: string | null): string {
  if (note === null) {
    return thread.root.line === undefined ? 'whole note' : `line ${thread.root.line}`;
  }
  const where = reanchor(note, thread.root);
  if (where.status === 'document') {
    return 'whole note';
  }
  if (where.status === 'detached' || where.from === undefined) {
    return 'detached — the passage is no longer in the note';
  }
  return `line ${lineAt(lineStarts(note), where.from)}`;
}

function messageLine(comment: MrsfComment): string {
  return `  ${comment.author || 'unknown'} (${comment.timestamp}): ${comment.text.replace(/\n/g, '\n    ')}`;
}

/** Where one place of a thread stands now; `recorded` when the note cannot be read. */
function lineOf(place: ChangePlace, note: string | null, recorded: string): string {
  if (note === null) {
    return recorded;
  }
  const { from } = reanchor(note, place);
  return from === undefined ? 'detached' : `line ${lineAt(lineStarts(note), from)}`;
}

/** The wordings a question offers, one line each. */
const offersOf = (root: MrsfComment, note: string | null): string[] =>
  wordingsOf(root).map(
    ({ label, place }) =>
      `  offers "${oneLine(label, 80)}": ${lineOf(place, note, `line ${place.line}`)} "${oneLine(place.selected_text ?? '')}" → "${oneLine(place.proposed)}"${place.proposed.trim() === '' ? ' (taken away)' : ''}`,
  );

export async function vaultComments(call: CommentCall, args: Record<string, unknown>): Promise<McpToolResult> {
  const found = await locateNote(call, args);
  if ('content' in found) {
    return found;
  }
  const threads = buildThreads(found.sidecar?.comments() ?? []);
  const withResolved = args['resolved'] === true;
  const shown = threads.filter((t) => withResolved || !t.root.resolved);
  const hidden = threads.length - shown.length;
  const tail = hidden > 0 ? ` (${plural(hidden, 'resolved thread')} not shown — pass resolved=true to see them)` : '';
  if (shown.length === 0) {
    return ok(`${found.path} has no ${withResolved ? '' : 'open '}comments${tail}.`);
  }
  const note = (await currentText(call.deps, found.vault.id, found.path))?.text ?? null;
  const blocks = shown.map((thread) => {
    const quote = thread.root.selected_text ?? thread.root.anchored_text;
    // req-829: a suggestion says so, with the text it proposes — a later review pass must see what stands;
    // req-830: a change in several places lists every place.
    const places = placesOf(thread.root);
    const kind = places.length > 0 ? ' suggestion' : '';
    // D-280: a settled change says how it was settled — accepted, rejected or superseded.
    const outcome = thread.root.resolved && places.length > 0 && thread.root.x_drey_outcome !== undefined ? ` ${thread.root.x_drey_outcome}` : '';
    const head = `[thread ${thread.root.id}] ${thread.root.resolved ? 'resolved' : 'open'}${outcome}${kind} · ${placeOf(thread, note)}`;
    // D-286: a superseded change waits for nothing: none of its places is proposed any more.
    const verb = thread.root.x_drey_outcome === 'superseded' ? 'no longer proposes' : 'proposes';
    const proposes =
      places.length === 0
        ? []
        : places.length === 1
          ? [`  ${verb}: "${oneLine(places[0]!.proposed, 400)}"`]
          : [
              `  ${verb} (${places.length} places): ${places
                .map((place) => `${lineOf(place, note, `${thread.root.line}`)} "${oneLine(place.selected_text ?? place.anchored_text ?? '')}" → "${oneLine(place.proposed, 160)}"${place.insertAfter ? ' after it' : ''}`)
                .join('; ')}`,
            ];
    const lines = [quote === undefined ? head : `${head}: "${oneLine(quote)}"`, ...proposes, ...offersOf(thread.root, note), messageLine(thread.root), ...thread.replies.map(messageLine)];
    return lines.join('\n');
  });
  return ok(`Comments on ${found.path} — ${plural(shown.length, 'thread')}${tail}:\n\n${blocks.join('\n\n')}`);
}

/**
 * One change in one thread: worked out once on what was read, so a refusal comes before the owner is asked, and again
 * on the comment file as it stands when it is written: a thread that went meanwhile takes nothing.
 */
async function changeThread(
  call: CommentCall,
  args: Record<string, unknown>,
  tool: string,
  change: (sidecar: MrsfSidecar, root: MrsfComment, at: SettleCall) => string | McpToolResult,
): Promise<McpToolResult> {
  const found = await locateForChange(call, args);
  if ('content' in found) {
    return found;
  }
  const { vault, path } = found;
  const id = typeof args['thread'] === 'string' ? args['thread'].trim() : '';
  const settling = async (): Promise<SettleCall> => ({ author: call.author, path, note: args['reopen'] === true ? await currentText(call.deps, vault.id, path) : null });
  const make = (sidecar: MrsfSidecar, at: SettleCall): string | McpToolResult => {
    const thread = buildThreads(sidecar.comments()).find((t) => t.root.id === id || t.replies.some((r) => r.id === id));
    return thread === undefined ? fail(`Error: ${path} has no comment thread "${id}". List them with vault_comments.`) : change(sidecar, thread.root, at);
  };
  const tried = make(found.sidecar ?? MrsfSidecar.create(path), await settling());
  const refused = typeof tried === 'string' ? await askedRefusal(call, found, tool, args) : tried;
  if (refused !== null) {
    return refused;
  }
  const at = await settling();
  const answer = await changeComments(call.deps, vault, path, (sidecar) => make(sidecar, at));
  return typeof answer === 'string' ? ok(answer) : answer;
}

export function vaultCommentReply(call: CommentCall, args: Record<string, unknown>): Promise<McpToolResult> {
  const text = typeof args['text'] === 'string' ? args['text'].trim() : '';
  if (text === '') {
    return Promise.resolve(fail('Error: `text` is empty — write the reply.'));
  }
  return changeThread(call, args, 'vault_comment_reply', (sidecar, root, at) => {
    sidecar.add({ id: newCommentId(), author: call.author, timestamp: mrsfTimestamp(), text, resolved: false, reply_to: root.id });
    return `Replied in thread ${root.id} on ${at.path} as ${call.author}.`;
  });
}

export function vaultCommentResolve(call: CommentCall, args: Record<string, unknown>): Promise<McpToolResult> {
  const reopen = args['reopen'] === true;
  return changeThread(call, args, 'vault_comment_resolve', (sidecar, root, at) => {
    const refused = reopen ? reopenRefusal(at, sidecar, root) : resolveRefusal(at, root);
    if (refused !== null) {
      return fail(refused);
    }
    // D-283: a change opened again has no outcome any more.
    sidecar.update(root.id, reopen ? { resolved: false, x_drey_outcome: null, x_drey_handed: null } : { resolved: true });
    return `Thread ${root.id} on ${at.path} is ${reopen ? 'open again' : 'resolved'}.`;
  });
}
