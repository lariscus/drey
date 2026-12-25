import { describe, expect, it } from 'vitest';
import { Faster } from './faster';
import { joined, TrimSilence, type SoundStep } from './sound-shape';

const MS = 24;
const silence = (ms: number): Int16Array => Int16Array.from({ length: ms * MS }, (_one, at) => (at % 7) - 3);
const tone = (ms: number, height = 8000, hertz = 120): Int16Array => Int16Array.from({ length: ms * MS }, (_one, at) => Math.round(height * Math.sin((2 * Math.PI * hertz * at) / 24_000)));
/** In stretches of an odd length, as the program writes them. */
const through = (step: SoundStep, samples: Int16Array): Int16Array => {
  const parts: Int16Array[] = [];
  for (let at = 0; at < samples.length; at += 1777) {
    parts.push(step.take(samples.slice(at, at + 1777)));
  }
  return joined([...parts, step.end()]);
};
const holds = (all: Int16Array, part: Int16Array): boolean => Buffer.from(all.buffer).includes(Buffer.from(part.buffer));

describe('TrimSilence', () => {
  it('cuts the silence around the words, and no sample of them: not the soft beginning, the pause inside or the last sound', () => {
    const words = joined([tone(70, 300), tone(400), silence(400), tone(200), silence(60), tone(20, 400)]);
    const out = through(new TrimSilence(), joined([silence(450), words, silence(550)]));
    expect(holds(out, words)).toBe(true);
    expect(out.length - words.length).toBeLessThanOrEqual(80 * MS);
  });

  it('does not take a click for the first word, and lets a whisper through', () => {
    const out = through(new TrimSilence(), joined([tone(10), silence(500), tone(300)]));
    expect(out.length).toBeLessThan(400 * MS);
    expect(through(new TrimSilence(), tone(300, 200))).toHaveLength(300 * MS);
  });
});

describe('Faster', () => {
  it.each([1, 1.15, 1.45])('keeps the length that %s promises, and the height of the voice', (speed) => {
    const out = through(new Faster(speed), tone(1500));
    expect(out).toHaveLength(Math.round((1500 * MS) / speed));
    let waves = 0;
    for (let at = 1; at < out.length; at++) {
      waves += out[at - 1]! < 0 && out[at]! >= 0 ? 1 : 0;
    }
    expect(waves / (out.length / 24_000)).toBeCloseTo(120, -0.7);
    // A piece laid at the wrong place would jump: the steepest step of this tone is 251.
    expect(Math.max(...out.slice(1, -600).map((sample, at) => Math.abs(sample - out[at]!)))).toBeLessThan(400);
  });
});
