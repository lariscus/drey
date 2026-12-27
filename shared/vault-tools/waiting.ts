import { canCarryReview, reviewSidecarPathFor, waitingProposals } from '../review';
import type { CurrentText } from './current-text';
import type { ToolScope } from './scope';
import { NO_VAULT, type VaultToolDeps } from './types';

/**
 * The proposals that wait beside a note, under its text ({@link waitingProposals}); `''`: none. The comment file is
 * judged like every file the reader gets something of, by its name and where it really lies: one it may not read is not
 * mentioned.
 */
export async function waitingBeside(deps: Pick<VaultToolDeps, 'vault'>, scope: ToolScope, note: { readonly vaultId: string; readonly path: string; readonly current: CurrentText }): Promise<string> {
  const { vaultId, path, current } = note;
  if (vaultId === NO_VAULT || !canCarryReview(path) || deps.vault.readReviewSidecar === undefined) {
    return '';
  }
  const text = await deps.vault.readReviewSidecar(path, vaultId).catch(() => null);
  const waiting = waitingProposals(text, current.text, current.changes);
  // Judged after the read, so a way that became a link meanwhile counts; only what is told binds the conversation.
  return waiting === null || (await scope.readRefusal(vaultId, reviewSidecarPathFor(path))) !== null ? '' : `\n\n${waiting}`;
}
