/**
 * The replay at the one read point (ADR-0141, review of the one read point H1): the replay sends an earlier owner's
 * turn's files again — the attachments re-read, the quote as typed — so each is judged again for THIS turn's reader,
 * where it really lies (`ctx.vault.judgeRead`: links followed, the deny list and the workspaces' lists included).
 * A refused file is not read; one that lies in a *Private* folder binds the conversation (a reader without the flag is
 * refused before the model is called). A file is judged in the vault it was attached from (recorded on the
 * attachment, `vaultId`), else in the active vault — never in another vault by fallback.
 *
 * The files an answer's tools read or changed (`tool-files.ts`) and its skills are judged the same way: where one is
 * closed or gone, neither its text nor its name is sent again.
 */
import type { MainPluginContext } from '../../../shared/plugin-api';
import { cleanPath, decideAccess, foreignFolderOf, foreignLabel, fromPrivate, isClosed, type VaultAccess } from '../../../shared/vault-tools';
import { isAbsoluteNotePath } from '../../../shared/conversation';
import type { ChatNoteTurn, ChatSkillMeta } from '../shared/chat-note.js';
import { toolSteps, type ToolFile } from './tool-files.js';

/** The read point's verdict on one file (`MainPluginContext.vault.judgeRead`). */
export interface ReadVerdict {
  readonly closed: string | null;
  readonly private: boolean;
  /** The folder with text from others it lies in, as the owner reads its name (ADR-0152). */
  readonly foreign?: string;
}

/** Judges reading one vault file for a reader with or without the *Private* flag; never rejects. */
export type ReadJudge = (path: string, opts: { readonly vaultId?: string; readonly mayReadPrivate: boolean }) => Promise<ReadVerdict>;

/** A recorded attachment: the chat note's, with the vault it was read in when the record keeps one. */
export interface StoredAttachment {
  readonly kind: string;
  readonly path: string;
  readonly vaultId?: string;
}

/** One file an earlier owner's turn carried: an attachment, or the file its quoted selection came from (`quote`). */
export interface HeldFile {
  readonly turn: number;
  readonly path: string;
  readonly vaultId: string | null;
  readonly quote: boolean;
}

/** The verdicts on a conversation's earlier files, for one turn's reader. */
export interface ReplayAccess {
  /** The conversation's earlier turns hold text of a file at all. */
  readonly held: boolean;
  /** One of them lies in a *Private* folder now. */
  readonly private: boolean;
  /** What of them holds text from others now, by its sources. */
  readonly foreign: readonly string[];
  /** The refusal of a file of turn `turn`; null when it may be read again. */
  closed(turn: number, path: string): string | null;
  /** Whether the file turn `turn`'s quote came from is refused. */
  quoteClosed(turn: number): boolean;
  /** Whether the reader may read the note a report became. One that is closed binds nothing: only its place is known here. */
  filedOpen(vaultId: string, path: string): boolean;
  /** The skills of turn `turn` (ADR-0181) whose file the reader may not read now, or that are gone: neither text nor name is sent again. */
  skillsClosed(turn: number): readonly ChatSkillMeta[];
  /** The tool entries of turn `turn`, by their index, that hold text of a file the reader may not read now, or that is gone. */
  stepsClosed(turn: number): ReadonlySet<number>;
  /** Every refused file, quote, tool entry and skill, named by its turn. */
  readonly refused: readonly string[];
  /** The vault a file of turn `turn` is read from. */
  vaultOf(turn: number, path: string): string | null;
}

/** What a turn on a reader without the flag is refused for, by its conversation's earlier files. */
export type HeldRefusal = 'bound' | 'unchecked';

/** Where the host cannot judge (an older host, a judge that failed): the file stays closed. */
export const NOT_JUDGED = 'the app could not check this file against the access lists, so it is not read';

/** Lists that cannot be read close every file (point 11). */
export const LISTS_UNREAD = 'the access lists of the workspaces could not be read, so no file of a vault is read';

const CLOSED_HERE = 'its folder is closed to this connection';

/** The host's read point as a {@link ReadJudge}; a host without one, or a failure, answers closed (fail closed). */
export function hostReadJudge(vault: Pick<MainPluginContext['vault'], 'judgeRead'>): ReadJudge {
  const closed: ReadVerdict = { closed: NOT_JUDGED, private: false };
  return async (path, opts) => vault.judgeRead(path, opts).catch(() => closed);
}

/**
 * The judge where the engine's host wires none (the specs): the access lists by name, the turn's own `access`
 * (built for its reader); lists that cannot be read close everything.
 */
export function nameJudge(access: VaultAccess | undefined, unreadable: boolean): ReadJudge {
  return async (path, opts) => {
    if (unreadable) {
      return { closed: LISTS_UNREAD, private: false };
    }
    if (access === undefined || opts.vaultId === undefined) {
      return { closed: null, private: false };
    }
    const folder = foreignFolderOf(access, opts.vaultId, path);
    const closed = isClosed(decideAccess(access, opts.vaultId, path)) ? CLOSED_HERE : null;
    return { closed, private: fromPrivate(access, opts.vaultId, path), ...(folder === null ? {} : { foreign: foreignLabel(opts.vaultId, folder) }) };
  };
}

/** Every file the owner's turns carried: attachments, and the file a stamped quote came from. */
export function heldFiles(turns: readonly ChatNoteTurn[], activeVaultId: string | null): HeldFile[] {
  const files: HeldFile[] = [];
  for (const [turn, entry] of turns.entries()) {
    if (entry.role !== 'user') {
      continue;
    }
    const attachments: readonly StoredAttachment[] = entry.attachments;
    for (const attachment of attachments) {
      files.push({ turn, path: attachment.path, vaultId: attachment.vaultId ?? activeVaultId, quote: false });
    }
    const selection = entry.meta.selection;
    if (selection !== undefined && selection !== 'none' && selection.path !== undefined) {
      files.push({ turn, path: selection.path, vaultId: selection.vault ?? activeVaultId, quote: true });
    }
  }
  return files;
}

const placeKey = (vaultId: string, path: string): string => `${vaultId}\u0000${path}`;

/** What the files of earlier turns are judged with. */
export interface ReplayJudging {
  readonly activeVaultId: string | null;
  readonly mayReadPrivate: boolean;
  /** The vaults a tool call may have named, by id or name. */
  readonly vaults?: readonly { readonly id: string; readonly name?: string }[];
  /** The path of a template by its name in the library; null: it names none. */
  readonly templateAt?: (name: string) => string | null;
}

/** Judges every earlier file, for the turn's reader. */
export async function judgeReplay(
  turns: readonly ChatNoteTurn[],
  judge: ReadJudge,
  opts: ReplayJudging,
): Promise<ReplayAccess> {
  const ask = forReader(judge, opts.mayReadPrivate);
  const files = heldFiles(turns, opts.activeVaultId);
  const verdicts = await Promise.all(files.map(ask));
  const filed = turns.flatMap((turn) => turn.tool.flatMap((entry) => (entry.kind === 'report' && entry.state === 'filed' ? [{ vaultId: entry.vault, path: entry.path }] : [])));
  const filedVerdicts = await Promise.all(filed.map(ask));
  const openPlaces = new Set(filed.filter((_, at) => filedVerdicts[at]!.closed === null).map(({ vaultId, path }) => placeKey(vaultId, path)));
  const key = (turn: number, path: string): string => `${turn}\u0000${path}`;
  const skills = await judgeSkills(turns, ask);
  const shut = skills.filter(({ verdict }) => verdict.closed !== null);
  const steps = await judgeSteps(turns, ask, opts);
  const shutSteps = steps.filter((step) => step.verdicts.some((verdict) => verdict.closed !== null));
  const all = [...verdicts, ...skills.map(({ verdict }) => verdict), ...steps.flatMap((step) => step.verdicts)];
  const closed = new Map<string, string>();
  const quotes = new Set<number>();
  const vaults = new Map<string, string | null>();
  for (const [at, file] of files.entries()) {
    const refusal = verdicts[at]!.closed;
    if (file.quote) {
      if (refusal !== null) quotes.add(file.turn);
      continue;
    }
    vaults.set(key(file.turn, file.path), file.vaultId);
    if (refusal !== null) closed.set(key(file.turn, file.path), refusal);
  }
  return {
    held: all.length > 0,
    private: all.some((verdict) => verdict.private),
    foreign: [...new Set(foreignOf(all))],
    closed: (turn, path) => closed.get(key(turn, path)) ?? null,
    quoteClosed: (turn) => quotes.has(turn),
    filedOpen: (vaultId, path) => openPlaces.has(placeKey(vaultId, path)),
    skillsClosed: (turn) => shut.filter((one) => one.turn === turn).map(({ skill }) => skill),
    stepsClosed: (turn) => new Set(shutSteps.filter((step) => step.turn === turn).map(({ at }) => at)),
    refused: [
      ...closed.keys(),
      ...[...quotes].map((turn) => key(turn, '')),
      ...shut.map(({ turn, skill }) => key(turn, `skill\u0000${placeKey(skill.vaultId, skill.path)}`)),
      ...shutSteps.map(({ turn, at }) => key(turn, `step\u0000${at}`)),
    ],
    vaultOf: (turn, path) => vaults.get(key(turn, path)) ?? opts.activeVaultId,
  };
}

/** One file, judged for the turn's reader. */
type AskJudge = (file: { readonly path: string; readonly vaultId: string | null }) => Promise<ReadVerdict>;

/**
 * Judges each file once for the turn's reader. One that is closed to a reader without the flag is judged a second time
 * as for one that has it: only that answer says whether it lies in a *Private* folder now, and its text already stands
 * in the conversation.
 */
function forReader(judge: ReadJudge, mayReadPrivate: boolean): AskJudge {
  const known = new Map<string, Promise<ReadVerdict>>();
  const judged = async (file: Parameters<AskJudge>[0]): Promise<ReadVerdict> => {
    const verdict = await judgeOne(judge, file, mayReadPrivate);
    return verdict.closed === null || verdict.private || mayReadPrivate ? verdict : { ...verdict, private: (await judgeOne(judge, file, true)).private };
  };
  return (file) => {
    const place = placeKey(file.vaultId ?? '', file.path);
    const answer = known.get(place) ?? judged(file);
    known.set(place, answer);
    return answer;
  };
}

/** The skills of every turn, put on his message or read for an answer, judged where their files lie now. */
function judgeSkills(turns: readonly ChatNoteTurn[], ask: AskJudge): Promise<readonly { readonly turn: number; readonly skill: ChatSkillMeta; readonly verdict: ReadVerdict }[]> {
  const held = turns.flatMap((entry, turn) => (entry.meta.skills ?? []).map((skill) => ({ turn, skill })));
  return Promise.all(held.map(async (one) => ({ ...one, verdict: await ask(one.skill) })));
}

/** The files of every tool entry, judged where they lie now; one the entry does not name cannot be judged open. A file outside every vault has no rule. */
function judgeSteps(turns: readonly ChatNoteTurn[], ask: AskJudge, opts: ReplayJudging): Promise<readonly { readonly turn: number; readonly at: number; readonly verdicts: readonly ReadVerdict[] }[]> {
  const held = turns.flatMap((entry, turn) =>
    toolSteps(entry).map(({ at, files }) => ({ turn, at, places: files.filter(({ path }) => !isAbsoluteNotePath(path)).map((file) => placeOf(file, turns[turn - 1]?.attachments ?? [], opts)) })),
  );
  return Promise.all(held.map(async ({ turn, at, places }) => ({ turn, at, verdicts: await Promise.all(places.map((place) => (place.path === '' ? { closed: NOT_JUDGED, private: false } : ask(place)))) })));
}

/**
 * Where a tool found a file, by the rules of its call (`ToolScope.locate`): the vault it was told or the one the path
 * is labelled with, else the vault of the attachment of that path, else the one in front.
 */
function placeOf(file: ToolFile, attached: readonly StoredAttachment[], { activeVaultId, vaults = [], templateAt }: ReplayJudging): { readonly path: string; readonly vaultId: string | null } {
  if (file.template === true) {
    return { path: templateAt?.(file.path) ?? '', vaultId: activeVaultId };
  }
  const whole = cleanPath(file.path);
  const label = vaults.find(({ id }) => whole.startsWith(`${id}:`))?.id;
  const path = label === undefined ? whole : cleanPath(whole.slice(label.length + 1));
  const named = file.vault === undefined ? label : (vaults.find(({ id, name }) => id === file.vault || name === file.vault)?.id ?? file.vault);
  return { path, vaultId: named ?? attached.find((one) => one.path === path)?.vaultId ?? activeVaultId };
}

/** The sources of text from others among judged files. */
export const foreignOf = (verdicts: readonly ReadVerdict[]): readonly string[] => verdicts.flatMap((verdict) => (verdict.foreign === undefined ? [] : [verdict.foreign]));

/**
 * Whether a turn is refused by its conversation's earlier files: a reader without the flag, when one lies in a *Private*
 * folder (`bound`), or when the lists cannot be read and there are any (`unchecked`: nothing says they are not Private).
 */
export function heldRefusal(access: ReplayAccess, mayReadPrivate: boolean, unreadable: boolean): HeldRefusal | null {
  if (mayReadPrivate) {
    return null;
  }
  if (access.private) {
    return 'bound';
  }
  return unreadable && access.held ? 'unchecked' : null;
}

/** A file outside every vault, by its own name: nobody marked where it comes from, so it counts as written by others. */
const outsideSource = (path: string): string => path.split(/[\\/]/).filter((part) => part !== '').pop() ?? path;

/** One file judged in its vault; a file without one (no active vault) is judged where the host reads by default. */
export async function judgeOne(judge: ReadJudge, file: { readonly path: string; readonly vaultId: string | null }, mayReadPrivate: boolean): Promise<ReadVerdict> {
  const verdict = await judge(file.path, { ...(file.vaultId === null ? {} : { vaultId: file.vaultId }), mayReadPrivate }).catch((): ReadVerdict => ({ closed: NOT_JUDGED, private: false }));
  return isAbsoluteNotePath(file.path) ? { ...verdict, foreign: outsideSource(file.path) } : verdict;
}
