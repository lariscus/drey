import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { blendThumbnail } from './blend-reader';

const TEST_FILES = path.join(__dirname, '..', 'test-files');

describe('blendThumbnail', () => {
  it('reads the thumbnail of an uncompressed and of a zstd-compressed .blend alike', async () => {
    const plain = await blendThumbnail(path.join(TEST_FILES, 'living-room.blend'));
    const packed = await blendThumbnail(path.join(TEST_FILES, 'living-room-compressed.blend'));
    expect(plain).toMatchObject({ width: 4, height: 2 });
    expect(packed).toEqual(plain);
  });

  it('answers null for a file that is no .blend', async () => {
    expect(await blendThumbnail(path.join(TEST_FILES, 'plate.stl'))).toBeNull();
  });
});
