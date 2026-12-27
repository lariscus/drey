import { createHash } from 'node:crypto';
import { cancelledError, orCancelled } from '../../shared/abort';
import type { ChatAttachment } from '../../shared/llm';
import { KEPT_LONG_SIDE, PICTURE_LONG_SIDE, type MadePicture, type PagesMade, type PictureMade, type PictureMaker } from '../../shared/pictures';
import type { DeskCall, DeskReply, Drawn, OpenDeskWindow } from './desk-page';
import { PICTURE_MAX_POINTS, pointsOf } from './picture-size';

/** A picture that takes longer is none anybody drew to be looked at. */
const PATIENCE_MS = 20_000;

export const pictureHash = (base64: string): string => createHash('sha256').update(base64, 'base64').digest('hex').slice(0, 32);

const madeOf = ({ width, height, base64, png }: Drawn): MadePicture => ({ attachment: { kind: 'image', mediaType: png === true ? 'image/png' : 'image/jpeg', base64 }, width, height, hash: pictureHash(base64) });

function madeAll(reply: DeskReply): PagesMade {
  if (reply.kind !== 'drawn') {
    return { kind: 'failed', fault: reply.kind === 'gone' ? 'too-hard' : 'no-picture' };
  }
  const { count, pictures, stopped } = reply.drawn;
  return stopped !== undefined && pictures.length === 0 ? { kind: 'failed', fault: stopped } : { kind: 'made', count, pictures: pictures.map(madeOf), ...(stopped === undefined ? {} : { stopped }) };
}

/**
 * Makes the pictures a model is shown. A file is decoded in a window of its own that sees nothing else, and what comes
 * out is drawn anew: no place, no camera, no name goes along. One after the other.
 */
export class PictureDesk implements PictureMaker {
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly open: OpenDeskWindow,
    private readonly patienceMs = PATIENCE_MS,
  ) {}

  picture(source: () => Promise<Uint8Array | null>, signal?: AbortSignal): Promise<PictureMade> {
    return this.one(source, { name: 'picture', args: [PICTURE_LONG_SIDE] }, signal);
  }

  kept(source: () => Promise<Uint8Array | null>, signal?: AbortSignal): Promise<PictureMade> {
    return this.one(source, { name: 'kept', args: [KEPT_LONG_SIDE] }, signal);
  }

  private async one(source: () => Promise<Uint8Array | null>, call: DeskCall, signal: AbortSignal | undefined): Promise<PictureMade> {
    const made = await this.fromFile(source, call, signal);
    return made.kind === 'made' ? { kind: 'made', picture: made.pictures[0]! } : made;
  }

  pages(source: () => Promise<Uint8Array | null>, { from, count }: { readonly from: number; readonly count: number }, signal?: AbortSignal): Promise<PagesMade> {
    return this.fromFile(source, { name: 'pages', args: [from, count, PICTURE_LONG_SIDE, PICTURE_MAX_POINTS] }, signal);
  }

  private fromFile(source: () => Promise<Uint8Array | null>, call: DeskCall, signal: AbortSignal | undefined): Promise<PagesMade> {
    return this.inTurn(signal, async () => {
      // Loaded only now: files that wait take no memory.
      const file = await source();
      if (file === null) {
        return { kind: 'failed', fault: 'too-large' };
      }
      const points = call.name === 'picture' || call.name === 'kept' ? pointsOf(file) : 0;
      if (points === null || points > PICTURE_MAX_POINTS) {
        return { kind: 'failed', fault: points === null ? 'no-picture' : 'too-large' };
      }
      return madeAll(await this.ask(file, call, signal));
    });
  }

  /** A picture of `text`, for the question whether a model sees; rejects when none could be drawn. */
  words(text: string, signal?: AbortSignal): Promise<ChatAttachment> {
    return this.inTurn(signal, async () => {
      const reply = await this.ask(new Uint8Array(), { name: 'words', args: [text] }, signal);
      if (reply.kind !== 'drawn') {
        throw new Error('no picture could be drawn');
      }
      return madeOf(reply.drawn.pictures[0]!).attachment;
    });
  }

  private inTurn<T>(signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> {
    const turn = this.last.then(() => {
      if (signal?.aborted === true) {
        throw cancelledError();
      }
      return work();
    });
    this.last = turn.catch(() => undefined);
    return orCancelled(turn, signal);
  }

  private async ask(file: Uint8Array, call: DeskCall, signal: AbortSignal | undefined): Promise<DeskReply> {
    const window = this.open(file);
    // Closing the window is what ends its work: the answer is then `gone`.
    const close = (): void => window.close();
    const clock = setTimeout(close, this.patienceMs);
    signal?.addEventListener('abort', close, { once: true });
    try {
      const reply = await window.ask(call);
      if (signal?.aborted === true) {
        throw cancelledError();
      }
      return reply;
    } finally {
      clearTimeout(clock);
      signal?.removeEventListener('abort', close);
      close();
    }
  }
}
