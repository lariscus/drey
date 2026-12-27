/**
 * ADR-0141 rule 3 for the words Drey itself writes into a note's comments: a whole-document answer that becomes a
 * suggestion, an answer that becomes a reply in a thread. The tools ask before such a change; this asks for a model
 * that has none. A conversation that read *Private* writes outside *Private* only when the owner agrees. After text
 * from others (ADR-0152) an answer goes into a thread only when he agrees; a rewrite waits for his click as a
 * suggestion, so it is not asked twice.
 */
import { isAbortError } from '../../../shared/abort';
import { writeAsks, type VaultAccess } from '../../../shared/vault-tools';
import type { AssistantOutcome } from '../shared/ask';
import type { PromptAction } from './system-prompt';

/** One change the owner is shown before Drey writes it. */
export interface OutsideChange {
  readonly path: string;
  readonly vaultId?: string;
  readonly before: string;
  readonly after: string;
  /** The words go into a thread of the note's comments, the note stays as it is. */
  readonly mode?: 'reply';
  /** Asked because the conversation read *Private*. */
  readonly reason?: 'private-read';
  /** Asked because it read text from others: the sources. */
  readonly foreign?: readonly string[];
}

export interface WordsOnlyPorts {
  /** Where a change at `path` really lands, links followed; rejects when it cannot be told. */
  landingOf?(path: string, vaultId: string | null): Promise<string>;
  /** Asks the owner; absent = declined. `signal`: Stop, which ends the question as a cancelled turn. */
  confirmOutside?(change: OutsideChange, signal?: AbortSignal): Promise<boolean>;
}

export interface WordsOnlyTurn {
  /** The note as the turn carried it; null: none, so nothing is written into one. */
  readonly note: { readonly path: string; readonly vaultId?: string | null; readonly body: string } | null;
  readonly action: PromptAction;
  /** The model answered with its tools: they asked for what they wrote, and its words are for the chat. */
  readonly tools: boolean;
  /** The conversation read *Private*. */
  readonly bound: boolean;
  /** The sources of text from others it read. */
  readonly foreign: readonly string[];
  readonly access: () => Promise<VaultAccess | undefined>;
  readonly activeVaultId: string | null;
  /** The answer without its fences: what is left of a declined rewrite. */
  readonly prose: string;
  readonly signal?: AbortSignal;
}

export interface WordsOnlyResult {
  readonly outcome: AssistantOutcome;
  /** The words are not written into the thread. */
  readonly held: boolean;
}

/** Whether a change to the turn's note leaves *Private*; what cannot be told counts as leaving it. */
async function landsOutside(ports: WordsOnlyPorts, turn: WordsOnlyTurn & { note: NonNullable<WordsOnlyTurn['note']> }): Promise<boolean> {
  const vaultId = turn.note.vaultId === undefined ? turn.activeVaultId : turn.note.vaultId;
  if (vaultId === null) {
    return true;
  }
  const right = await turn.access().catch(() => undefined);
  const landing = ports.landingOf === undefined ? turn.note.path : await ports.landingOf(turn.note.path, vaultId).catch(() => null);
  return landing === null || writeAsks(right, vaultId, landing, true);
}

/** Nobody could be asked: not written. A stopped turn is no answer of his and ends the turn. */
function unlessStopped(error: unknown): false {
  if (isAbortError(error)) {
    throw error;
  }
  return false;
}

/** The outcome after the owner's answer, where one was needed. Rejects when the turn was stopped meanwhile. */
export async function confirmWords(ports: WordsOnlyPorts, turn: WordsOnlyTurn, outcome: AssistantOutcome): Promise<WordsOnlyResult> {
  const { note } = turn;
  const writes = outcome.kind === 'edit' || turn.action === 'reply';
  if (note === null || !writes) {
    return { outcome, held: false };
  }
  const outside = turn.bound && (await landsOutside(ports, { ...turn, note }));
  if (!outside && (turn.foreign.length === 0 || outcome.kind === 'edit')) {
    return { outcome, held: false };
  }
  if (outside && turn.tools && outcome.kind !== 'edit') {
    return { outcome, held: true };
  }
  const change = outcome.kind === 'edit' ? { before: outcome.before, after: outcome.after } : { before: '', after: outcome.text, mode: 'reply' as const };
  const vaultId = typeof note.vaultId === 'string' ? { vaultId: note.vaultId } : {};
  const because = { ...(outside ? { reason: 'private-read' as const } : {}), ...(turn.foreign.length > 0 ? { foreign: turn.foreign } : {}) };
  const agreed = (await ports.confirmOutside?.({ path: note.path, ...vaultId, ...change, ...because }, turn.signal).catch(unlessStopped)) === true;
  if (agreed) {
    return { outcome, held: false };
  }
  return { outcome: outcome.kind === 'edit' ? { kind: 'answer', text: turn.prose || 'The change was not made.' } : outcome, held: turn.action === 'reply' };
}
