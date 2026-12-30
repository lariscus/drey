/**
 * The pictures of a message from a page outside Drey (ADR-0215): kept beside the chat as the ones he pastes at the desk
 * are, so the same rules judge them and the same words say which ones the model did not get.
 */
import { refusedNotice, sortTurnAttachments, type RefusedAttachment } from '../../../shared/conversation';
import type { OwnerChatMessage } from '../../../shared/plugin-api';
import { stagedAsset } from '../shared/stage.js';

export interface PictureFiles {
  /** Writes the picture beside the note `beside` and answers its name as that note would write it. */
  readonly save: (bytes: Uint8Array, ext: string, beside: string, vaultId: string) => Promise<string>;
  /** Puts a file away again. */
  readonly drop: (path: string, vaultId: string) => Promise<unknown>;
}

export type RefusedWords = Parameters<typeof refusedNotice>[1];

const ENDINGS: Readonly<Record<string, string>> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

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
    const { kept, refused } = sortTurnAttachments(pictures.map(({ name, mime, data }) => ({ kind: 'image-data', path: name, mime, data })));
    const own = new AwayPictures(files, vaultId, new Map(), refused);
    try {
      for (const one of kept) {
        if (one.kind === 'image-data') {
          const stored = await files.save(Buffer.from(one.data, 'base64'), ENDINGS[one.mime] ?? 'png', beside, vaultId);
          own.names.set(stagedAsset(beside, stored), pictures.find(({ data }) => data === one.data)?.name ?? one.mime);
        }
      }
    } catch (error) {
      await own.drop();
      throw error;
    }
    return own;
  }

  /** What the ask carries of them. */
  ask(): { readonly images?: string[]; readonly imageVaults?: Readonly<Record<string, string>> } {
    const images = [...this.names.keys()];
    return images.length === 0 ? {} : { images, imageVaults: Object.fromEntries(images.map((path) => [path, this.vaultId])) };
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
