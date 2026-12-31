/**
 * The pictures and PDFs of a message from a page outside Drey (ADR-0215): kept beside the chat as the ones he attaches at the desk
 * are, so the same rules judge them and the same words say which ones the model did not get.
 */
import { IMAGE_DATA_MAX_COUNT, IMAGE_DATA_TOTAL_BYTES, refusedNotice, sortTurnAttachments, type RefusedAttachment } from '../../../shared/conversation';
import { isPdfPath } from '../../../shared/pdf-text';
import type { OwnerChatMessage, OwnerChatPicture } from '../../../shared/plugin-api';
import type { AwayAsk } from '../shared/ask-turn.js';
import { stagedAsset } from '../shared/stage.js';

export interface PictureFiles {
  /** Writes the file beside the note `beside`, under `name` where there is one, and answers its name as that note would write it. */
  readonly save: (bytes: Uint8Array, ext: string, beside: string, vaultId: string, name?: string) => Promise<string>;
  /** Puts a file away again. */
  readonly drop: (path: string, vaultId: string) => Promise<unknown>;
}

export type RefusedWords = Parameters<typeof refusedNotice>[1];

const ENDINGS: Readonly<Record<string, string>> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

const PDF = 'application/pdf';
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const bytesOf = (data: string): number => Buffer.byteLength(data, 'base64');

/** What of the PDFs the message still has room for beside its pictures, whose sizes are `taken`. */
function pdfsIn(pdfs: readonly OwnerChatPicture[], taken: readonly number[]): { readonly kept: readonly OwnerChatPicture[]; readonly refused: readonly RefusedAttachment[] } {
  const refused: RefusedAttachment[] = [];
  let [count, bytes] = [taken.length, taken.reduce((sum, size) => sum + size, 0)];
  const kept = pdfs.filter((one) => {
    const size = bytesOf(one.data);
    const reason = one.data.length % 4 !== 0 || !BASE64.test(one.data) ? 'malformed' : count >= IMAGE_DATA_MAX_COUNT || bytes + size > IMAGE_DATA_TOTAL_BYTES ? 'over-budget' : null;
    if (reason !== null) {
      refused.push({ path: one.name, reason });
      return false;
    }
    [count, bytes] = [count + 1, bytes + size];
    return true;
  });
  return { kept, refused };
}

export class AwayPictures {
  private constructor(
    private readonly files: PictureFiles,
    private readonly vaultId: string,
    /** By its path in the vault, what the page calls it. */
    private readonly names: Map<string, string>,
    private readonly malformed: readonly RefusedAttachment[],
  ) {}

  /** Leaves no file behind where one cannot be written. */
  static async keep({ chat, pictures = [] }: Pick<OwnerChatMessage, 'chat' | 'pictures'>, files: PictureFiles, home: () => Promise<{ readonly vaultId: string; readonly chatsDir: string } | null>): Promise<AwayPictures> {
    const { vaultId, chatsDir } = (pictures.length === 0 ? null : await home()) ?? { vaultId: '', chatsDir: '' };
    // A new chat has no note yet; it will lie in the same folder.
    const beside = chat ?? `${chatsDir}/new.md`;
    const isPdf = ({ mime }: OwnerChatPicture): boolean => mime === PDF;
    const { kept, refused } = sortTurnAttachments(pictures.filter((one) => !isPdf(one)).map(({ name, mime, data }) => ({ kind: 'image-data', path: name, mime, data })));
    const pdfs = pdfsIn(pictures.filter(isPdf), kept.flatMap((one) => (one.kind === 'image-data' ? [bytesOf(one.data)] : [])));
    const own = new AwayPictures(files, vaultId, new Map(), [...refused, ...pdfs.refused]);
    try {
      for (const one of kept) {
        if (one.kind === 'image-data') {
          const stored = await files.save(Buffer.from(one.data, 'base64'), ENDINGS[one.mime] ?? 'png', beside, vaultId);
          own.names.set(stagedAsset(beside, stored), pictures.find(({ data }) => data === one.data)?.name ?? one.mime);
        }
      }
      for (const { name, data } of pdfs.kept) {
        const stored = await files.save(Buffer.from(data, 'base64'), 'pdf', beside, vaultId, isPdfPath(name) ? name : `${name}.pdf`);
        own.names.set(stagedAsset(beside, stored), name);
      }
    } catch (error) {
      await own.drop();
      throw error;
    }
    return own;
  }

  /** What the ask carries of them. */
  ask(): Pick<AwayAsk, 'images' | 'imageVaults' | 'files'> {
    const paths = [...this.names.keys()];
    const [images, pdfs] = [paths.filter((path) => !isPdfPath(path)), paths.filter(isPdfPath)];
    return {
      ...(images.length === 0 ? {} : { images, imageVaults: Object.fromEntries(images.map((path) => [path, this.vaultId])) }),
      ...(pdfs.length === 0 ? {} : { files: pdfs.map((path) => ({ path, vaultId: this.vaultId })) }),
    };
  }

  /** What the model did not get, for the owner; empty: it got all. */
  left(refused: readonly RefusedAttachment[], words: RefusedWords): string {
    return refusedNotice([...this.malformed, ...refused.map((one) => ({ ...one, path: this.names.get(one.path) ?? one.path }))], words);
  }

  /** Nothing of the message is in a chat: the page holds the pictures, and sends them again with it. */
  async drop(): Promise<void> {
    await Promise.all([...this.names.keys()].map((path) => this.files.drop(path, this.vaultId).catch(() => undefined)));
  }
}
