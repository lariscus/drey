/**
 * ADR-0141 rule 3 for the words Drey itself writes into a note's comments: a whole-document answer that becomes a
 * suggestion, an answer that becomes a reply in a thread. The tools ask before such a change; this asks for a model
 * that has none. A conversation that read *Private* writes outside *Private* only when the owner agrees.
 */
import { writeAsks, type VaultAccess } from '../../../shared/vault-tools';
import type { AssistantOutcome } from '../shared/ask';

/** One change the owner is shown before Drey writes it. */
export interface OutsideChange {
  readonly path: string;
  readonly vaultId?: string;
  readonly before: string;
  readonly after: string;
  /** The words go into a thread of the note's comments, the note stays as it is. */
  readonly mode?: 'reply';
}

export interface WordsOnlyPorts {
  /** Where a change at `path` really lands, links followed; rejects when it cannot be told. */
  landingOf?(path: string, vaultId: string | null): Promise<string>;
  /** Asks the owner; absent = declined. */
  confirmOutside?(change: OutsideChange): Promise<boolean>;
}

export interface WordsOnlyTurn {
  /** The note as the turn carried it; null: none, so nothing is written into one. */
  readonly note: { readonly path: string; readonly vaultId?: string | null; readonly body: string } | null;
  readonly action: 'ask' | 'reply' | 'review';
  /** The model answered with its tools: they asked for what they wrote, and its words are for the chat. */
  readonly tools: boolean;
  /** The conversation read *Private*. */
  readonly bound: boolean;
  readonly access: () => Promise<VaultAccess | undefined>;
  readonly activeVaultId: string | null;
  /** The answer without its fences: what is left of a declined rewrite. */
  readonly prose: string;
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

/** The outcome after the owner's answer, where one was needed. */
export async function confirmWords(ports: WordsOnlyPorts, turn: WordsOnlyTurn, outcome: AssistantOutcome): Promise<WordsOnlyResult> {
  const { note } = turn;
  const writes = outcome.kind === 'edit' || turn.action === 'reply';
  if (!turn.bound || note === null || !writes || !(await landsOutside(ports, { ...turn, note }))) {
    return { outcome, held: false };
  }
  if (turn.tools && outcome.kind !== 'edit') {
    return { outcome, held: true };
  }
  const change = outcome.kind === 'edit' ? { before: outcome.before, after: outcome.after } : { before: '', after: outcome.text, mode: 'reply' as const };
  const vaultId = typeof note.vaultId === 'string' ? { vaultId: note.vaultId } : {};
  const agreed = (await ports.confirmOutside?.({ path: note.path, ...vaultId, ...change }).catch(() => false)) === true;
  if (agreed) {
    return { outcome, held: false };
  }
  return { outcome: outcome.kind === 'edit' ? { kind: 'answer', text: turn.prose || 'The change was not made.' } : outcome, held: turn.action === 'reply' };
}
