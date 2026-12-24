import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OutputBatcher } from './output-batcher';

describe('OutputBatcher', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends the chunks of one interval as one frame', () => {
    const frames: string[] = [];
    const batcher = new OutputBatcher({ flush: (chunk) => frames.push(chunk), intervalMs: 8 });
    batcher.push('a');
    batcher.push('b');
    vi.advanceTimersByTime(7);
    expect(frames).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(frames).toEqual(['ab']);
    batcher.push('c');
    vi.advanceTimersByTime(8);
    expect(frames).toEqual(['ab', 'c']);
  });

  it('sends at once when the frame reaches its size cap', () => {
    const frames: string[] = [];
    const batcher = new OutputBatcher({ flush: (chunk) => frames.push(chunk), maxSize: 10 });
    batcher.push('12345');
    batcher.push('67890');
    expect(frames).toEqual(['1234567890']);
    expect(batcher.pending).toBe(0);
    vi.advanceTimersByTime(20);
    expect(frames).toHaveLength(1);
  });

  it('flushes on demand and ignores empty chunks', () => {
    const frames: string[] = [];
    const batcher = new OutputBatcher({ flush: (chunk) => frames.push(chunk) });
    batcher.push('');
    batcher.flush();
    expect(frames).toEqual([]);
    batcher.push('tail');
    batcher.flush();
    expect(frames).toEqual(['tail']);
    vi.advanceTimersByTime(20);
    expect(frames).toEqual(['tail']);
  });
});
