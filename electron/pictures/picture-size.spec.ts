import { describe, expect, it } from 'vitest';
import { pointsOf } from './picture-size';

/** A file that begins with these parts, long enough to be one. */
const file = (...parts: (string | number[])[]): Buffer => Buffer.concat([...parts.map((part) => (typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part))), Buffer.alloc(30)]);

describe('how large a picture is, before it is opened', () => {
  it.each<[string, Buffer, number]>([
    ['PNG', file('\x89PNG\r\n\x1a\n', [0, 0, 0, 13], 'IHDR', [0, 0, 0x3e, 0x80, 0, 0, 0x3e, 0x80]), 16_000 * 16_000],
    ['GIF', file('GIF89a', [0x2c, 0x01, 0x64, 0x00]), 300 * 100],
    ['JPEG, behind its other parts', file([0xff, 0xd8, 0xff, 0xe1, 0, 6, 1, 2, 3, 4, 0xff, 0xff, 0xc4, 0, 2, 0xff, 0xc2, 0, 11, 8, 0x04, 0x00, 0x02, 0x00]), 1024 * 512],
    ['WebP, extended', file('RIFF    WEBPVP8X', [10, 0, 0, 0, 0, 0, 0, 0, 0x7f, 0x0c, 0, 0xff, 0x01, 0]), 3200 * 512],
    ['WebP, lossless', file('RIFF    WEBPVP8L', [0, 0, 0, 0, 0x2f, 0x2b, 0xc1, 0x18, 0]), 300 * 100],
    ['WebP, lossy', file('RIFF    WEBPVP8 ', [0, 0, 0, 0, 0, 0, 0, 0x9d, 0x01, 0x2a, 0x2c, 0x01, 0x64, 0x00]), 300 * 100],
  ])('%s', (_name, bytes, points) => {
    expect(pointsOf(new Uint8Array(bytes))).toBe(points);
  });

  it('is not known of anything else', () => {
    expect([file('<svg width="9" height="9">'), file('BM'), file([0xff, 0xd8, 0, 0]), file([0xff, 0xd8, 0xff, 0xd9]), Buffer.from('GIF8')].map((bytes) => pointsOf(new Uint8Array(bytes)))).toEqual([null, null, null, null, null]);
  });
});
