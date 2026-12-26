import { describe, expect, it } from 'vitest';
import { takeBack } from './take-back';

const back = (now: string, before: string, after: string) => takeBack(now, { before, after });

describe('takeBack', () => {
  it('gives the text before when nothing was typed since', () => {
    expect(back('a\nB\nc\n', 'a\nb\nc\n', 'a\nB\nc\n')).toEqual({ text: 'a\nb\nc\n', clashes: [] });
  });

  it('keeps what he typed elsewhere, also in the lines right beside the change', () => {
    expect(back('A\nB\nC!\nd\n', 'a\nb\nc\nd\n', 'A\nb\nc\nd\n').text).toBe('a\nB\nC!\nd\n');
    expect(back('| 1 | NEW |\n| 2 | mine |\n', '| 1 | old |\n| 2 | x |\n', '| 1 | NEW |\n| 2 | x |\n')).toEqual({ text: '| 1 | old |\n| 2 | mine |\n', clashes: [] });
  });

  it('keeps lines he added around lines the change had put in, and takes only those out', () => {
    expect(back('a\nmine above\nnew 1\nnew 2\nmine below\nz\n', 'a\nz\n', 'a\nnew 1\nnew 2\nz\n')).toEqual({ text: 'a\nmine above\nmine below\nz\n', clashes: [] });
  });

  it('brings a removed passage back where it was, beside his additions', () => {
    expect(back('a\nc\nmine\n', 'a\nb\nc\n', 'a\nc\n').text).toBe('a\nb\nc\nmine\n');
  });

  it('does not decide where both wrote: it names both texts, and his stay unless he says otherwise', () => {
    const now = 'a\nnew and mine\nc\n';
    const change = { before: 'a\nold\nc\n', after: 'a\nnew\nc\n' };
    const result = takeBack(now, change);
    expect(result).toEqual({ text: now, clashes: [{ from: 2, to: 15, now: 'new and mine\n', before: 'old\n' }] });
    expect(takeBack(now, change, () => 'before').text).toBe('a\nold\nc\n');
  });

  it('asks when he typed inside lines the change had put in, and when he deleted them in part', () => {
    expect(back('a\nnew 1\nmine\nnew 2\nz\n', 'a\nz\n', 'a\nnew 1\nnew 2\nz\n').clashes).toEqual([{ from: 2, to: 19, now: 'new 1\nmine\nnew 2\n', before: '' }]);
    expect(back('a\nnew 1\nz\n', 'a\nz\n', 'a\nnew 1\nnew 2\nz\n').clashes).toHaveLength(1);
  });

  it('has nothing left to do where the change is gone already', () => {
    expect(back('a\nold\nc\n', 'a\nold\nc\n', 'a\nnew\nc\n')).toEqual({ text: 'a\nold\nc\n', clashes: [] });
  });

  it('keeps a missing last line break, and separates lines that come after such a line', () => {
    expect(back('a\nB', 'a\nb', 'a\nB').text).toBe('a\nb');
    expect(back('a\nb\nmine', 'a\nb', 'a\nb\nnew').clashes).toHaveLength(1);
    expect(back('mine\na\nb\nc', 'a\nb', 'a\nb\nc').text).toBe('mine\na\nb');
  });

  it('leaves the date a save sets alone', () => {
    const head = (date: string, text: string): string => `---\nupdated: ${date}\n---\n${text}\n`;
    expect(back(head('2026-12-26', 'new'), head('2026-01-01', 'old'), head('2026-01-01', 'new'))).toEqual({ text: head('2026-12-26', 'old'), clashes: [] });
  });

  it('loses no line of his, whatever he typed (random texts)', () => {
    let seed = 7;
    const next = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    const edit = (lines: readonly string[], mark: string): string[] => {
      const out = [...lines];
      for (let i = 0; i < 3; i++) {
        const at = next(out.length + 1);
        out.splice(at, next(3), ...Array.from({ length: next(3) }, (_, k) => `${mark}${i}${k}-${next(1000)}`));
      }
      return out;
    };
    const text = (lines: readonly string[]): string => lines.map((line) => `${line}\n`).join('');
    for (let round = 0; round < 500; round++) {
      const before = Array.from({ length: 2 + next(8) }, (_, i) => `line ${i % 5}`);
      const after = edit(before, 'model');
      const now = edit(after, 'mine');
      const result = back(text(now), text(before), text(after));
      for (const line of now.filter((one) => one.startsWith('mine'))) {
        expect(result.text.split('\n')).toContain(line);
      }
      expect(back(text(after), text(before), text(after)).text).toBe(text(before));
    }
  });
});
