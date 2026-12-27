import { reviewSidecarPathFor } from '../../../shared/review';
import type { ReadVerdict } from './replay-access';

export interface WaitingBesidePorts {
  /** `ctx.vault.waitingProposals`; absent: nothing rides the turn. */
  waitingProposals?(path: string, vaultId: string, text: string): Promise<string | null>;
}

/** What reading the comment file means for the conversation, recorded before the model hears of it. */
export interface WaitingBesideReads {
  /** The read point's word on one file of a vault, for this turn's reader. */
  judge(file: { readonly path: string; readonly vaultId: string }): Promise<ReadVerdict>;
  notePrivate(): Promise<void>;
  noteForeign(sources: readonly string[]): Promise<void>;
}

/**
 * The proposals that wait beside the attached note, for the turn's message; `''`: none. They stand in the comment file
 * and not in the note, so a model that gets only the note's text would propose the same a second time. The comment file
 * is judged as the note is: one that is closed to this reader is not mentioned.
 */
export async function waitingBeside(
  ports: WaitingBesidePorts,
  note: { readonly path: string; readonly body: string; readonly vaultId?: string } | null,
  reads: WaitingBesideReads,
): Promise<string> {
  if (note === null || note.vaultId === undefined || ports.waitingProposals === undefined) {
    return '';
  }
  const waiting = await ports.waitingProposals(note.path, note.vaultId, note.body).catch(() => null);
  if (waiting === null) {
    return '';
  }
  const verdict = await reads.judge({ path: reviewSidecarPathFor(note.path), vaultId: note.vaultId });
  if (verdict.closed !== null) {
    return '';
  }
  if (verdict.private) {
    await reads.notePrivate();
  }
  await reads.noteForeign(verdict.foreign === undefined ? [] : [verdict.foreign]);
  return `\n\n\`${note.path}\`: ${waiting}`;
}
