/**
 * The vault as the drawing tools use it: a `.drawio.png` reads as one text (a `data:` address), so a drawing takes the
 * same way through the write rules, the question and the change record whatever its format.
 */
import { DrawingError } from '../drawing/drawing-error';
import { drawingFormat, MAX_FILE_CHARS, pngFromText, pngToText } from '../drawing/drawing-file';
import { NoteChangedError } from '../note-changed';
import type { OpenDocs, ToolVault } from './types';

const isPng = (path: string): boolean => drawingFormat(path) === 'png';

/** Refuses a file too long to be read before anything of it is. */
export async function assertReadableSize(vault: ToolVault, path: string, vaultId: string): Promise<void> {
  if (((await vault.fileSize?.(path, vaultId)) ?? 0) > MAX_FILE_CHARS) {
    throw new DrawingError('too-large');
  }
}

/** `settle`: whether every open editor of the file has its work on disk. */
export function drawingVault(vault: ToolVault, settle: OpenDocs['settle']): ToolVault {
  const active = (vaultId: string | undefined): string => vaultId ?? vault.getActiveVaultId() ?? '';
  let read: Uint8Array | null = null;
  const own: Partial<ToolVault> = {
    async readFile(path, vaultId) {
      if (!isPng(path) || vault.readBytes === undefined) {
        return vault.readFile(path, vaultId);
      }
      read = await vault.readBytes(path, active(vaultId), MAX_FILE_CHARS);
      if (read === null) {
        throw new DrawingError('too-large');
      }
      // No time: the write asks for the very bytes that were read.
      return { content: pngToText(read), modifiedMs: 0 };
    },
    async writeFile(path, content, vaultId, opts) {
      // Between the read and now lie the drawing of the picture and the owner's answer: what he drew meanwhile is in the file after this, and the write is refused.
      if ((await settle?.(active(vaultId), path)) === false) {
        throw new NoteChangedError();
      }
      if (!isPng(path)) {
        return vault.writeFile(path, content, vaultId, opts);
      }
      const bytes = pngFromText(content);
      if (bytes === null || read === null || vault.replaceBytes === undefined) {
        throw new NoteChangedError();
      }
      await vault.replaceBytes(path, active(vaultId), bytes, read);
      return 0;
    },
    otherEncoding: async (path, vaultId) => !isPng(path) && (await vault.otherEncoding?.(path, vaultId)) === true,
  };
  // The host's vault is an object with methods: what is not named here stays its own.
  return new Proxy(vault, {
    get(target, key) {
      const mine = own[key as keyof ToolVault];
      const found: unknown = mine ?? Reflect.get(target, key);
      return typeof found === 'function' && mine === undefined ? found.bind(target) : found;
    },
  });
}
