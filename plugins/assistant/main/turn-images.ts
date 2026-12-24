/**
 * The images of an ask as the model gets them, and those it does not get, each with its reason: the window
 * says them under the answer, as it says what main left out (`TurnResult.refused`).
 */
import type { RefusedAttachment } from '../../../shared/conversation';
import type { ChatAttachment } from '../../../shared/llm';
import type { AskRequest } from '../shared/ask';

const IMAGE_MEDIA_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

export interface ImagePorts {
  /** Absolute path of a vault asset, or null when it is not in the vault. */
  resolveAssetPath(path: string, vaultId?: string): string | null;
  readAssetBase64(absPath: string): Promise<string | null>;
}

export interface TurnImages {
  readonly attachments: readonly ChatAttachment[];
  readonly refused: readonly RefusedAttachment[];
}

/** `taken`: whether the provider takes images at all. An image is read in the vault main judged it in. */
export async function turnImages(ports: ImagePorts, request: Pick<AskRequest, 'images' | 'imageVaults'>, taken: boolean): Promise<TurnImages> {
  const read = await Promise.all(request.images.map((path) => imageOf(ports, path, request.imageVaults?.[path], taken)));
  return {
    attachments: read.flatMap((one) => ('kind' in one ? [one] : [])),
    refused: read.flatMap((one) => ('reason' in one ? [one] : [])),
  };
}

async function imageOf(ports: ImagePorts, path: string, vaultId: string | undefined, taken: boolean): Promise<ChatAttachment | RefusedAttachment> {
  const mediaType = IMAGE_MEDIA_TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()];
  if (!taken || mediaType === undefined) {
    return { path, reason: 'unsupported' };
  }
  const absolute = ports.resolveAssetPath(path, vaultId);
  if (absolute === null) {
    return { path, reason: 'missing' };
  }
  const base64 = await ports.readAssetBase64(absolute);
  return base64 === null ? { path, reason: 'unreadable' } : { kind: 'image', mediaType, base64 };
}
