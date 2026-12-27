import type { ChatAttachment } from '../llm';
import { PDF_MAX_BYTES } from '../pdf-text';
import type { LookRoom } from './look-room';

/** The long side of a picture on its way to a model: more, and the common models shrink it themselves. */
export const PICTURE_LONG_SIDE = 1568;

/** The long side of a picture of the web that comes into the vault. */
export const KEPT_LONG_SIDE = 2560;

/** So many pictures one look shows at most. */
export const PICTURES_AT_ONCE = 4;

/** A picture file with more bytes than this is not opened: the limit of a PDF, which is one as well. */
export const PICTURE_MAX_BYTES = PDF_MAX_BYTES;

const PICTURE = /\.(?:png|jpe?g|webp|gif)$/i;

/** Whether a path names a picture a model can be shown. */
export const isPicturePath = (path: string): boolean => PICTURE.test(path);

/** A picture as it goes to a model: drawn anew, so nothing but what is seen is left of the file. */
export interface MadePicture {
  readonly attachment: ChatAttachment;
  readonly width: number;
  readonly height: number;
  /** Names the bytes, so that the window can show the very same picture. */
  readonly hash: string;
}

/** Why a file gave no picture; `incomplete`: something on the page could not be drawn, and it would look as if it were not there. */
export type PictureFault = 'too-large' | 'no-picture' | 'too-hard' | 'incomplete';

export type PagesMade = { readonly kind: 'made'; /** How many pages the PDF has. */ readonly count: number; readonly pictures: readonly MadePicture[]; /** Why the page after these was not made, where it was asked for. */ readonly stopped?: PictureFault } | { readonly kind: 'failed'; readonly fault: PictureFault };

export type PictureMade = { readonly kind: 'made'; readonly picture: MadePicture } | { readonly kind: 'failed'; readonly fault: PictureFault };

/** Makes the picture of a file. `source` is asked for the bytes when its turn comes; null: the file is too large. */
export interface PictureMaker {
  picture(source: () => Promise<Uint8Array | null>, signal?: AbortSignal): Promise<PictureMade>;
  /** The picture as it may stay in the vault: larger, and a PNG where the file is one or a GIF. */
  kept(source: () => Promise<Uint8Array | null>, signal?: AbortSignal): Promise<PictureMade>;
  /** Pages of a PDF, `count` of them from `from` on (counted from 1); none where it ends before. */
  pages(source: () => Promise<Uint8Array | null>, asked: { readonly from: number; readonly count: number }, signal?: AbortSignal): Promise<PagesMade>;
}

/** Whether a model sees pictures; `unknown`: it could not be asked, with the reason. */
export type Sight = { readonly kind: 'sees' } | { readonly kind: 'blind' } | { readonly kind: 'unknown'; readonly reason: string };

/** A call that may show its model pictures. */
export interface LookSession {
  /** The model as its owner reads it. */
  readonly model: string;
  /** Asked before the first file is opened. */
  sight(signal?: AbortSignal): Promise<Sight>;
  readonly room: LookRoom;
}
