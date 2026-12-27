import { describe, expect, it, vi } from 'vitest';
import type { MadePicture, PictureMaker } from '../../shared/pictures';
import type { DeskCall, DeskReply, OpenDeskWindow } from './desk-page';
import { LookedPictures } from './looked-pictures';
import { pictureHash, PictureDesk } from './picture-desk';

const drawn = (base64: string): DeskReply => ({ kind: 'drawn', drawn: { count: 1, pictures: [{ width: 2, height: 1, base64 }] } });

/** Windows that answer with `reply`; without one they work until they are closed. */
function windows(reply?: (call: DeskCall, file: Uint8Array) => DeskReply) {
  const log: string[] = [];
  const open: OpenDeskWindow = (file) => {
    log.push(`open ${file.at(-1)}`);
    let end: (reply: DeskReply) => void = () => undefined;
    return {
      ask: (call) => new Promise((resolve) => (reply === undefined ? (end = resolve) : resolve(reply(call, file)))),
      close: () => (log.push('close'), end({ kind: 'gone' })),
    };
  };
  return { log, open };
}

/** A PNG of `side` x `side` points as far as its first bytes say, told from others by its last one. */
const png = (last: number, side = 9): Uint8Array => {
  const bytes = Buffer.alloc(40);
  bytes.write('\x89PNG\r\n\x1a\n', 'latin1');
  bytes.writeUInt32BE(side, 16);
  bytes.writeUInt32BE(side, 20);
  return new Uint8Array(bytes.fill(last, 39));
};
const file = (last: number, side?: number) => async (): Promise<Uint8Array> => png(last, side);

describe('the picture desk', () => {
  it('draws one file after the other, each in a window that goes with it, at most 1568 points long', async () => {
    const calls: DeskCall[] = [];
    const { log, open } = windows((call, bytes) => (calls.push(call), drawn(Buffer.from(bytes.subarray(-1)).toString('base64'))));
    const desk = new PictureDesk(open);
    const [one] = await Promise.all([desk.picture(file(1)), desk.picture(file(2))]);
    expect(one).toEqual({ kind: 'made', picture: { attachment: { kind: 'image', mediaType: 'image/jpeg', base64: 'AQ==' }, width: 2, height: 1, hash: pictureHash('AQ==') } });
    expect(log).toEqual(['open 1', 'close', 'open 2', 'close']);
    expect(calls[0]).toEqual({ name: 'picture', args: [1568] });
  });

  it('gives up on a file that takes too long, that is none, or that is too large to open', async () => {
    const { log, open } = windows();
    expect(await new PictureDesk(open, 1).picture(file(1))).toEqual({ kind: 'failed', fault: 'too-hard' });
    expect(log.slice(0, 2)).toEqual(['open 1', 'close']);
    expect(await new PictureDesk(windows(() => ({ kind: 'refused' })).open).picture(file(1))).toEqual({ kind: 'failed', fault: 'no-picture' });
    expect(await new PictureDesk(open).picture(async () => null)).toEqual({ kind: 'failed', fault: 'too-large' });
  });

  it('opens no window for a picture that unpacks to too much, or for a file that is none', async () => {
    const { log, open } = windows(() => drawn('AQ=='));
    const desk = new PictureDesk(open);
    expect(await desk.picture(file(1, 8_001))).toEqual({ kind: 'failed', fault: 'too-large' });
    expect(await desk.picture(async () => new Uint8Array(40))).toEqual({ kind: 'failed', fault: 'no-picture' });
    expect(log).toEqual([]);
    expect(await desk.picture(file(1, 8_000))).toMatchObject({ kind: 'made' });
  });

  it('gives the pages before one that could not be drawn whole, and says why it ended', async () => {
    const page = { width: 2, height: 1, base64: 'AQ==' };
    const ended = (...pictures: (typeof page)[]): PictureDesk => new PictureDesk(windows(() => ({ kind: 'drawn', drawn: { count: 9, pictures, stopped: 'incomplete' } })).open);
    expect(await ended(page).pages(file(1), { from: 1, count: 4 })).toMatchObject({ kind: 'made', count: 9, pictures: [{ width: 2 }], stopped: 'incomplete' });
    expect(await ended().pages(file(1), { from: 1, count: 4 })).toEqual({ kind: 'failed', fault: 'incomplete' });
  });

  it('a stop ends the wait for the file of another turn', async () => {
    const { open } = windows();
    const [stop, other] = [new AbortController(), new AbortController()];
    const desk = new PictureDesk(open, 60_000);
    const running = desk.picture(file(1), other.signal);
    const waiting = desk.picture(file(2), stop.signal);
    stop.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    other.abort();
    await expect(running).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('ends with the turn, and the next one is drawn all the same', async () => {
    const { open, log } = windows();
    const stop = new AbortController();
    const desk = new PictureDesk(open, 60_000);
    const running = desk.picture(file(1), stop.signal);
    const waiting = desk.picture(file(2), stop.signal);
    await vi.waitFor(() => expect(log).toEqual(['open 1']));
    stop.abort();
    await expect(running).rejects.toMatchObject({ name: 'AbortError' });
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    expect(log.filter((line) => line === 'open 2')).toEqual([]);
    expect(await desk.picture(async () => null)).toEqual({ kind: 'failed', fault: 'too-large' });
  });
});

describe('the pictures a model was shown', () => {
  const from = (byte: number) => async (): Promise<Uint8Array> => new Uint8Array([byte]);
  const pictureOf = (...bytes: number[]): MadePicture => {
    const base64 = Buffer.from(bytes).toString('base64');
    return { attachment: { kind: 'image', mediaType: 'image/jpeg', base64 }, width: 1, height: 1, hash: pictureHash(base64) };
  };
  const maker: PictureMaker = {
    picture: async (source) => ({ kind: 'made', picture: pictureOf(...((await source()) ?? [])) }),
    kept: async (source) => ({ kind: 'made', picture: pictureOf(...((await source()) ?? []), 0) }),
    pages: async (source, { from, count }) => {
      const bytes = [...((await source()) ?? [])];
      return { kind: 'made', count: 9, pictures: Array.from({ length: count }, (_, at) => pictureOf(...bytes, from + at)) };
    },
  };
  const at = { vaultId: 'v', path: 'a.png' };

  it('are given again from memory, and from the file only while it gives the very same one', async () => {
    let onDisk = new Uint8Array([1]);
    const read: string[] = [];
    const again = (): LookedPictures => new LookedPictures(maker, async ({ path }) => (read.push(path), onDisk));
    const looked = again();
    const made = await looked.picture(from(1));
    const hash = made.kind === 'made' ? made.picture.hash : '';
    expect([[...(await looked.bytes(hash, at))!.bytes], read]).toEqual([[1], []]);
    expect([[...(await again().bytes(hash, at))!.bytes], read]).toEqual([[1], ['a.png']]);
    onDisk = new Uint8Array([2]);
    expect(await again().bytes(hash, at)).toBeNull();
  });

  it('are of a PDF the one page', async () => {
    const made = await new LookedPictures(maker, async () => null).pages(from(1), { from: 3, count: 2 });
    const hash = made.kind === 'made' ? made.pictures[1]!.hash : '';
    const later = new LookedPictures(maker, async () => new Uint8Array([1]));
    expect([...(await later.bytes(hash, { vaultId: 'v', path: 'a.pdf', page: 4 }))!.bytes]).toEqual([1, 4]);
    expect(await later.bytes('0'.repeat(32), { vaultId: 'v', path: 'a.pdf', page: 3 })).toBeNull();
  });

  it('hold one to be kept only once the window has to show it, with what it is', async () => {
    const looked = new LookedPictures(maker, async () => null);
    const made = await looked.kept(from(1));
    const picture = made.kind === 'made' ? { ...made.picture, attachment: { ...made.picture.attachment, mediaType: 'image/png' } } : null;
    expect(await looked.bytes(picture!.hash, at)).toBeNull();
    looked.show(picture!);
    expect(await looked.bytes(picture!.hash, at)).toMatchObject({ mediaType: 'image/png' });
  });

  it('say nothing where the file is gone', async () => {
    expect(await new LookedPictures(maker, () => Promise.reject(new Error('gone'))).bytes('0'.repeat(32), at)).toBeNull();
  });
});
