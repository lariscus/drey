/**
 * The one write of a note's comments by a tool (ADR-0113): the change is worked out on the comment file as it
 * stands while the note's save lock is held, so what the owner or another agent wrote meanwhile stays. A change that
 * no longer fits answers its refusal from inside, and nothing is written.
 */
import { isNoteLockUnavailable } from '../../packages/workspace/src/note-history/note-lock-unavailable';
import { openSidecar, sidecarText, UnreadableSidecarError, type MrsfSidecar } from '../review';
import type { ScopedVault } from './scope';
import { fail, type McpToolResult, type VaultToolDeps } from './types';

/** Changes `sidecar` in place and answers for the model, or refuses: then nothing is written. Never waits. */
export type CommentChange = (sidecar: MrsfSidecar) => string | McpToolResult;

/** Whether this host can change comments at all. */
export const canChangeComments = (deps: Pick<VaultToolDeps, 'vault'>): boolean =>
  deps.vault.readReviewSidecar !== undefined && deps.vault.changeReviewSidecar !== undefined;

/** Makes `change` on the comments of `path` and announces it; the answer of the change, or why nothing was written. */
export async function changeComments(
  deps: Pick<VaultToolDeps, 'vault' | 'announceReview'>,
  vault: ScopedVault,
  path: string,
  change: CommentChange,
): Promise<string | McpToolResult> {
  let answer: string | McpToolResult = fail('Error: comments are not available here.');
  try {
    await deps.vault.changeReviewSidecar?.(
      path,
      (text) => {
        const sidecar = openSidecar(text, path);
        answer = change(sidecar);
        return typeof answer === 'string' ? sidecarText(sidecar, text) : text;
      },
      vault.id,
    );
  } catch (error) {
    if (error instanceof UnreadableSidecarError) {
      return fail(`Error: the comments file of ${path} cannot be changed by this app (${error.message}). It is left as it is, and nothing was written.`);
    }
    if (isNoteLockUnavailable(error)) {
      return fail(`Error: the comments of ${path} are being written elsewhere right now. Nothing was written; try again in a moment.`);
    }
    throw error;
  }
  if (typeof answer === 'string') {
    deps.announceReview?.(vault.id, path);
  }
  return answer;
}
