/**
 * The images of an ask as the model gets them, and those it does not get, each with its reason: the window
 * says them under the answer, as it says what main left out (`TurnResult.refused`).
 */
import type { AttachmentRefusal, RefusedAttachment } from '../../../shared/conversation';
import { isAbortError } from '../../../shared/abort';
import type { ChatAttachment } from '../../../shared/llm';
import { isPicturePath } from '../../../shared/pictures';
import type { AskRequest } from '../shared/ask';

export interface ImagePorts {
  /** Absolute path of a vault asset, or null when it is not in the vault. */
  resolveAssetPath(path: string, vaultId?: string): string | null;
  /**
   * The files as they go to the turn's model, each in its place, null where one gives no picture; null altogether for a
   * model that sees none. Rejects where that could not be found out, and when the turn is stopped.
   */
  picturesOf(absolutePaths: readonly string[], taskId?: string): Promise<readonly (ChatAttachment | null)[] | null>;
}

export interface TurnImages {
  readonly attachments: readonly ChatAttachment[];
  readonly refused: readonly RefusedAttachment[];
}

export const NO_IMAGES: TurnImages = { attachments: [], refused: [] };

type Made = Awaited<ReturnType<ImagePorts['picturesOf']>> | 'unchecked';

/** `taken`: whether the provider takes images at all. An image is read in the vault main judged it in. */
export async function turnImages(ports: ImagePorts, request: Pick<AskRequest, 'images' | 'imageVaults'>, taken: boolean, taskId?: string): Promise<TurnImages> {
  const refusals = new Map<string, AttachmentRefusal>();
  const files: { readonly path: string; readonly absolute: string }[] = [];
  for (const path of request.images) {
    const absolute = taken && isPicturePath(path) ? ports.resolveAssetPath(path, request.imageVaults?.[path]) : undefined;
    if (absolute === undefined || absolute === null) {
      refusals.set(path, absolute === null ? 'missing' : 'unsupported');
    } else {
      files.push({ path, absolute });
    }
  }
  const made: Made = files.length === 0 ? [] : await ports.picturesOf(files.map(({ absolute }) => absolute), taskId).catch(unlessStopped);
  const attachments = files.flatMap(({ path }, index) => {
    const picture = Array.isArray(made) ? made[index] : null;
    if (picture === null || picture === undefined) {
      refusals.set(path, made === null ? 'blind' : made === 'unchecked' ? 'unchecked' : 'unreadable');
      return [];
    }
    return [picture as ChatAttachment];
  });
  return { attachments, refused: request.images.flatMap((path) => (refusals.has(path) ? [{ path, reason: refusals.get(path)! }] : [])) };
}

function unlessStopped(error: unknown): 'unchecked' {
  if (isAbortError(error)) {
    throw error;
  }
  return 'unchecked';
}
