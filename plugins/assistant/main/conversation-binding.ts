/**
 * The conversation binding (ADR-0141, owner 2026-12-21; it replaces the per-answer marking of
 * milestones 896 and 937): a note conversation that ever read a folder on the *Private* list stays bound to
 * connections allowed to read private folders. An assistant turn records that it read one as `meta.localOnly: true`
 * (the key milestone 896 wrote, so older conversations stay bound); the conversation is bound while any turn holds it.
 * D-293: the read also stands in the note's frontmatter (`readPrivate: true`), written when it happens, so a turn that
 * failed or was cut from the note leaves it.
 * What a turn carries and what its earlier turns carried is judged at the read point by real path (`ReadJudge`).
 */
import { HAND_OVER_BOUND, OWN_TABS_SOURCE, decideAccess, isClosed, type VaultAccess } from '../../../shared/vault-tools';
import type { AskRequest } from '../shared/ask';
import type { ChatNoteAttachment, ChatNoteTurn, ChatNoteView } from '../shared/chat-note.js';
import type { ErrandRefusalKey } from './errand-turn';
import { foreignOf, heldRefusal, judgeOne, judgeReplay, type ReadJudge, type ReadVerdict, type ReplayAccess, type ReplayJudging } from './replay-access.js';

/** The catalog's sentence a bound conversation's turn on a connection without the flag fails with. */
export const BOUND_KEY = 'assistant.ask.bound';
/** What it carries is *Private* and its chat could not take the record: nothing is sent. */
export const UNRECORDED_KEY = 'assistant.ask.unrecorded';

/** The same for text from others (ADR-0152). */
export const FOREIGN_UNRECORDED_KEY = 'assistant.ask.foreign_unrecorded';

/** The catalog's sentence such a turn fails with while the lists cannot be read and earlier turns carried files. */
export const UNCHECKED_KEY = 'assistant.ask.history_unchecked';

/** Settings changed the connection while the turn was prepared: what it carries was judged for the one before. */
export const CONNECTION_CHANGED_KEY = 'assistant.ask.connection_changed';

/** A skill on the message is not there any more, not in use, or its folder is closed to the connection. */
export const SKILL_AWAY_KEY = 'assistant.ask.skill_away';

/** The catalog keys a turn is refused with before anything is sent. */
export type AskRefusalKey = typeof BOUND_KEY | typeof UNCHECKED_KEY | typeof UNRECORDED_KEY | typeof FOREIGN_UNRECORDED_KEY | typeof CONNECTION_CHANGED_KEY | typeof SKILL_AWAY_KEY | ErrandRefusalKey;

/** Point 9 of the access review: the refusal of `build` in a bound conversation — to the model (Pia's too). */
export const BUILD_BOUND = HAND_OVER_BOUND;

/** M3: the refusal of a web or MCP call in a bound conversation — to the model. */
export const EXTERNAL_BOUND =
  'Error: no web search, web page or outside tool is used in this conversation: it read a folder on the Private list, and what it read could ride out in the call. Answer from what you have, and tell the user what you would have looked up.';

/** M2: the companion's tool that puts a line on her memory card (the tickets plugin's `propose`). */
export const COMPANION_PROPOSE_TOOL = 'propose';

/** M2: the refusal of a memory line in a bound conversation — to the model. */
export const MEMORY_LINE_BOUND =
  'Error: nothing is proposed for the memory from this conversation: it read a folder on the Private list, and the memory is read by connections not allowed to read private folders too. Tell the user what you would have proposed instead.';

/** Whether a note conversation is bound: one of its turns read a *Private* folder. */
export function isBound({ frontmatter, turns }: Pick<ChatNoteView, 'frontmatter' | 'turns'>): boolean {
  return frontmatter.readPrivate === true || turns.some((turn) => turn.role === 'assistant' && turn.meta.localOnly === true);
}

type Carried = Pick<AskRequest, 'note' | 'extraFiles' | 'images' | 'imageVaults' | 'selection' | 'selectionIn' | 'noteKey'>;

/** The file the quoted selection came from: its own, else the note's, else the doc key's (`vaultId::path`). */
function quotedFile(request: Carried): { readonly path: string; readonly vaultId?: string } | null {
  if (request.selection === undefined) {
    return null;
  }
  const key = request.noteKey?.split('::') ?? [];
  return request.selectionIn ?? request.note ?? (key.length === 2 ? { vaultId: key[0]!, path: key[1]! } : null);
}

/** Every vault file a turn carries, with its vault (a file without one: the active vault). */
function carriedFiles(request: Carried, activeVaultId: string | null): { readonly path: string; readonly vaultId: string | null }[] {
  const quoted = quotedFile(request);
  return [
    ...(request.note === null ? [] : [request.note]),
    ...request.extraFiles,
    ...request.images.map((path) => ({ path, vaultId: request.imageVaults?.[path] })),
    ...(quoted === null ? [] : [quoted]),
  ].map((file) => ({ path: file.path, vaultId: file.vaultId ?? activeVaultId }));
}

/** H3: the read point's word on every file a turn carries, judged where each really lies. */
function judgeCarried(request: Carried, judge: ReadJudge, activeVaultId: string | null, mayReadPrivate: boolean): Promise<readonly ReadVerdict[]> {
  return Promise.all(carriedFiles(request, activeVaultId).map((file) => judgeOne(judge, file, mayReadPrivate)));
}

/** Point 11: whether a turn carries any file of a vault at all — what counts as Private while the lists cannot be read. */
export function carriesVaultFile(request: Carried): boolean {
  return request.note !== null || request.extraFiles.length > 0 || request.images.length > 0 || request.selection !== undefined;
}

/** The attachments an owner's turn records, each with the vault it was read in (main's stamp, else the active vault). */
export function recordedAttachments(request: Carried, activeVaultId: string | null): (ChatNoteAttachment & { readonly vaultId?: string })[] {
  const vault = (vaultId: string | undefined): { vaultId?: string } => {
    const id = vaultId ?? activeVaultId;
    return id === null ? {} : { vaultId: id };
  };
  return [
    ...(request.note !== null ? [{ kind: 'note' as const, path: request.note.path, ...vault(request.note.vaultId) }] : []),
    ...request.extraFiles.map((file) => ({ kind: 'note' as const, path: file.path, ...vault(file.vaultId) })),
    ...request.images.map((path) => ({ kind: 'image' as const, path, alt: '', ...vault(request.imageVaults?.[path]) })),
  ];
}

/** What {@link bindTurn} decides for one turn. */
export interface TurnBinding {
  /** The catalog key the turn is refused with, before anything is written or sent; null when it runs. */
  readonly refusal: AskRefusalKey | null;
  /** The ask without the files closed to this reader. */
  readonly request: AskRequest;
  /** The earlier turns' files as judged for this reader — what the replay reads again. */
  readonly held: ReplayAccess;
  /** Whether the turn read a *Private* folder already, before any tool runs. */
  readonly readPrivate: boolean;
  /** The sources of text from others among what the turn carries and its earlier turns carried (ADR-0152). */
  readonly foreign: readonly string[];
}

export interface BindTurnInput extends Pick<ReplayJudging, 'vaults' | 'templateAt'> {
  readonly asked: AskRequest;
  readonly earlier: readonly ChatNoteTurn[];
  readonly mayReadPrivate: boolean;
  /** Point 11: the workspaces' lists could not be read. */
  readonly unreadable: boolean;
  /** The turn's access by name (the lists for its reader); undefined outside a workspace. */
  readonly gate: VaultAccess | undefined;
  readonly judge: ReadJudge;
  readonly activeVaultId: string | null;
}

/**
 * The binding of one turn (H1, H3): its conversation's earlier files judged again for its reader — a reader without
 * the flag is refused when one lies in *Private*, or when the lists cannot be read and there are any; then what it
 * carries, judged where it really lies. Point 11: lists that cannot be read judge nothing, so a flagged turn that
 * carries a file of a vault counts as having read Private, and an unflagged one carries none.
 */
export async function bindTurn(input: BindTurnInput): Promise<TurnBinding> {
  const { asked, mayReadPrivate, unreadable, activeVaultId } = input;
  const held = await judgeReplay(input.earlier, input.judge, { activeVaultId, mayReadPrivate, vaults: input.vaults, templateAt: input.templateAt });
  const refusal = heldRefusal(held, mayReadPrivate, unreadable);
  const refused = refusal === 'bound' ? BOUND_KEY : refusal === 'unchecked' ? UNCHECKED_KEY : null;
  const excluding = unreadable && !mayReadPrivate ? 'all' : input.gate;
  const request = excluding === undefined ? asked : withoutExcluded(asked, excluding, activeVaultId);
  if (refused !== null) {
    return { refusal: refused, request, held, readPrivate: false, foreign: [] };
  }
  const carried = await judgeCarried(request, input.judge, activeVaultId, mayReadPrivate);
  const readPrivate = unreadable && mayReadPrivate ? carriesVaultFile(request) : carried.some((verdict) => verdict.private);
  // Marks that cannot be read say nothing about a file, so what is carried then counts by its own name.
  const foreign = unreadable ? withOwnTabs(carriedFiles(request, activeVaultId).map(({ path }) => path)) : foreignOf(carried);
  return { refusal: null, request, held, readPrivate: held.private || readPrivate, foreign: [...held.foreign, ...foreign, ...(request.foreign ?? [])] };
}

/** Nor whether one of them is the record of a conversation that read the owner's tabs. */
const withOwnTabs = (paths: readonly string[]): readonly string[] => (paths.length === 0 ? paths : [...paths, OWN_TABS_SOURCE]);

/**
 * req-817 (decision 8): the ask without the files the lists close to this reader — the attached note, the
 * reference files and the images are judged by the right of the vault they lie in (a file without a vault, an image:
 * the active one). Main's gate admitted them by real path already; this is the plugin's own second look.
 */
function withoutExcluded(request: AskRequest, access: VaultAccess | 'all', activeVaultId: string | null): AskRequest {
  const excluded = (file: { path: string; vaultId?: string }): boolean => {
    const vaultId = file.vaultId ?? activeVaultId;
    return vaultId !== null && (access === 'all' || isClosed(decideAccess(access, vaultId, file.path)));
  };
  const noteExcluded = request.note !== null && excluded(request.note);
  // Point 7 of the access review: the selection is a piece of the focused note — it goes where that note goes, never past
  // it; with the note chip off the note is the one the doc key names (`vaultId::path`).
  const focused = quotedFile(request);
  const { selection, ...rest } = request;
  return {
    ...rest,
    ...(selection !== undefined && (focused === null || !excluded(focused)) ? { selection } : {}),
    note: noteExcluded ? null : request.note,
    extraFiles: request.extraFiles.filter((file) => !excluded(file)),
    images: request.images.filter((path) => !excluded({ path, vaultId: request.imageVaults?.[path] })),
  };
}
