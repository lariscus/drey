import type { MadePicture, PagesMade, PictureMade, PictureMaker } from '../../shared/pictures';

/** So many pictures stay in memory, for the thumbnails under the steps. */
const KEPT = 24;

/** Where a picture came from. */
export interface PictureFile {
  readonly vaultId: string;
  readonly path: string;
  /** Of a PDF. */
  readonly page?: number;
}

/**
 * The pictures that went to a model, by their hash, for the window that shows them under the step. They are written
 * nowhere: one that is not in memory any more is made again from its file, and given out only when it is the very same.
 */
export class LookedPictures implements PictureMaker {
  private readonly memory = new Map<string, MadePicture>();

  constructor(
    private readonly maker: PictureMaker,
    private readonly read: (file: PictureFile) => Promise<Uint8Array | null>,
  ) {}

  async picture(source: () => Promise<Uint8Array | null>, signal?: AbortSignal): Promise<PictureMade> {
    const made = await this.maker.picture(source, signal);
    if (made.kind === 'made') {
      this.show(made.picture);
    }
    return made;
  }

  /** Not remembered: only {@link show} says that the window needs it. */
  kept(source: () => Promise<Uint8Array | null>, signal?: AbortSignal): Promise<PictureMade> {
    return this.maker.kept(source, signal);
  }

  async pages(source: () => Promise<Uint8Array | null>, asked: { readonly from: number; readonly count: number }, signal?: AbortSignal): Promise<PagesMade> {
    const made = await this.maker.pages(source, asked, signal);
    if (made.kind === 'made') {
      made.pictures.forEach((picture) => this.show(picture));
    }
    return made;
  }

  /** The picture with `hash`, null when the file gives another one by now, or none. */
  async bytes(hash: string, file: PictureFile): Promise<{ readonly bytes: Uint8Array; readonly mediaType: string } | null> {
    if (!this.memory.has(hash)) {
      const source = (): Promise<Uint8Array | null> => this.read(file);
      await (file.page === undefined ? this.picture(source) : this.pages(source, { from: file.page, count: 1 })).catch(() => undefined);
    }
    const found = this.memory.get(hash);
    return found === undefined ? null : { bytes: new Uint8Array(Buffer.from(found.attachment.base64, 'base64')), mediaType: found.attachment.mediaType };
  }

  /** The window may ask for it now. */
  show(picture: MadePicture): void {
    this.memory.delete(picture.hash);
    this.memory.set(picture.hash, picture);
    for (const oldest of this.memory.keys()) {
      if (this.memory.size <= KEPT) {
        break;
      }
      this.memory.delete(oldest);
    }
  }
}
