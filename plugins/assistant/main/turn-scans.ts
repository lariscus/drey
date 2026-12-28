/**
 * Attached PDFs without text, for a model that has no tools to open them: their first pages go along as pictures, as
 * attached images do. A model with tools looks at the pages itself (`vault_look`). A model that takes PDFs gets every
 * attached one as the file it is (`LlmCapabilities.pdfAttachments`).
 */
import type { AttachmentRefusal } from '../../../shared/conversation';
import { isAbortError } from '../../../shared/abort';
import type { ChatAttachment } from '../../../shared/llm';
import { PDF_ATTACHED, isPdfPath, scannedPages, scanShownLine } from '../../../shared/pdf-text';
import { PICTURES_AT_ONCE } from '../../../shared/pictures';
import type { AskFile } from '../shared/ask';
import type { ImagePorts } from './turn-images';

export interface ScanPorts extends Pick<ImagePorts, 'resolveAssetPath'> {
  /** At most the first `count` pages of the PDF as pictures, none where they cannot be drawn; null, and rejects, as `picturesOf` does. */
  pagesOf(absolutePath: string, count: number, taskId?: string): Promise<readonly ChatAttachment[] | null>;
}

export interface TurnScans {
  readonly attachments: readonly ChatAttachment[];
  /** What stands for each PDF shown, by its place among the files. */
  readonly lines: ReadonlyMap<number, string>;
  /** Why one was not shown, where there is more to say than that this model takes no PDF. */
  readonly refusals: ReadonlyMap<number, AttachmentRefusal>;
}

export const NO_SCANS: TurnScans = { attachments: [], lines: new Map(), refusals: new Map() };

/** `room`: how many pictures the message still takes. `whole`: the model takes a PDF as a file. */
export async function turnScans(ports: ScanPorts, files: readonly AskFile[], room: number, { taskId, whole }: { readonly taskId?: string | undefined; readonly whole?: boolean } = {}): Promise<TurnScans> {
  const attachments: ChatAttachment[] = [];
  const lines = new Map<number, string>();
  const refusals = new Map<number, AttachmentRefusal>();
  for (const [index, { path, body, vaultId }] of files.entries()) {
    const count = !isPdfPath(path) ? null : whole === true ? 1 : scannedPages(body);
    const left = Math.min(PICTURES_AT_ONCE, room) - attachments.length;
    if (count === null) {
      continue;
    }
    const absolute = left <= 0 ? null : ports.resolveAssetPath(path, vaultId);
    if (absolute === null) {
      refusals.set(index, left <= 0 ? 'over-budget' : 'missing');
      continue;
    }
    const pages = await ports.pagesOf(absolute, left, taskId).catch((error: unknown) => {
      if (isAbortError(error)) {
        throw error;
      }
      return 'unchecked' as const;
    });
    if (pages === null || pages === 'unchecked' || pages.length === 0) {
      refusals.set(index, pages === null ? 'blind' : pages === 'unchecked' ? 'unchecked' : 'unreadable');
      continue;
    }
    attachments.push(...pages);
    lines.set(index, whole === true ? PDF_ATTACHED : scanShownLine(count, pages.length));
  }
  return { attachments, lines, refusals };
}
