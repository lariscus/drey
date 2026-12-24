import { describe, expect, it } from 'vitest';
import { followLine } from './ocr-place';

/** The picture's line, found again after the note changed while its text was read. */

const PIC = '![scan](pics/a.png)';
const image = { path: 'pics/a.png', docPath: 'n.md' };
const follow = (then: string[], line: number, now: string[]): number | null => followLine({ buffer: then.join('\n'), lineNumber: line }, now.join('\n'), image);

describe('followLine', () => {
  it('moves with lines put in or taken out above it, and stays for a change below', () => {
    expect(follow(['# N', PIC, 'end'], 2, ['# N', PIC, 'end'])).toBe(2);
    expect(follow(['# N', PIC, 'end'], 2, ['new', 'more', '# N', PIC, 'end'])).toBe(4);
    expect(follow(['a', 'b', PIC, 'end'], 3, ['b', PIC, 'end'])).toBe(2);
    expect(follow(['# N', PIC, 'end'], 2, ['# N', PIC, 'end', 'more'])).toBe(2);
  });

  it('is found when the note changed on both sides of it', () => {
    expect(follow(['a', PIC, 'z'], 2, ['new', 'a2', PIC, 'z2'])).toBe(3);
  });

  it('keeps apart two places of one picture', () => {
    expect(follow(['a', PIC, 'b', PIC, 'z'], 4, ['a2', 'x', PIC, 'b', PIC, 'z2'])).toBe(5);
    expect(follow(['a', PIC, 'b', PIC, 'z'], 2, ['a2', 'x', PIC, 'b', PIC, 'z2'])).toBe(3);
  });

  it('follows the picture when its own line was edited', () => {
    expect(follow(['a', PIC], 2, ['a', 'b', 'See ![receipt](pics/a.png)'])).toBe(3);
  });

  it('answers none when the picture is gone, or nothing tells which of several it was', () => {
    expect(follow(['a', PIC, 'z'], 2, ['a', 'z'])).toBeNull();
    expect(follow(['a', PIC, 'b', PIC, 'z'], 2, ['a2', 'b', PIC, 'c', PIC, 'd', PIC, 'z2'])).toBeNull();
  });
});
