import { describe, expect, it, vi } from 'vitest';
import { SoundQueue, type SoundOutput } from './sound-queue';

function output() {
  const sources: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; onended: unknown }[] = [];
  const clock = { currentTime: 10 };
  const made = {
    get currentTime() {
      return clock.currentTime;
    },
    destination: {},
    createBuffer: (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => {
      const source = { buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null };
      sources.push(source);
      return source;
    },
    close: vi.fn(() => Promise.resolve()),
  };
  return { made: made as unknown as SoundOutput, sources, clock, close: made.close };
}

const second = (): Uint8Array => new Uint8Array(48_000);

describe('SoundQueue', () => {
  it('plays each stretch where the last one ends, and a pause between two sentences', () => {
    const { made, sources } = output();
    const queue = new SoundQueue(() => made);
    queue.play(second());
    queue.play(second());
    queue.pause(500);
    queue.play(second());
    const starts = sources.map((source) => source.start.mock.calls[0]![0] as number);
    expect(starts[1]! - starts[0]!).toBeCloseTo(1);
    expect(starts[2]! - starts[1]!).toBeCloseTo(1.5);
    expect(queue.ahead()).toBeCloseTo(3.58);
  });

  it('stops every sound at once when it is emptied, also what was to come', () => {
    const { made, sources, close } = output();
    const queue = new SoundQueue(() => made);
    queue.play(second());
    queue.play(second());
    queue.clear();
    expect(sources.every((source) => source.stop.mock.calls.length === 1)).toBe(true);
    expect(close).toHaveBeenCalledOnce();
    expect(queue.ahead()).toBe(0);
  });
});
