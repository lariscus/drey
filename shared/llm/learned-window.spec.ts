import { describe, expect, it } from 'vitest';
import { LearnedWindows, windowExceeded } from './learned-window';

const SENT = { totalTokens: 200_000, budgetTokens: 380_000 };

describe('a prompt longer than the window', () => {
  it.each([
    "This model's maximum context length is 131072 tokens. However, your messages resulted in 140000 tokens.",
    'context_length_exceeded',
    'prompt is too long: 214513 tokens > 200000 maximum',
    'The request exceeds the available context size, try increasing it',
    'Input is too long for requested model.',
  ])('is told from the words of the provider: %s', (message) => {
    expect(windowExceeded(new Error(message))).toBe(true);
    expect(windowExceeded(Object.assign(new Error('HTTP 400'), { detail: message }))).toBe(true);
    expect(windowExceeded(new Error('failed', { cause: new Error(message) }))).toBe(true);
  });

  it.each(['The API key was rejected.', 'fetch failed', 'Rate limit reached: too many requests', 'HTTP 500'])('is not any other refusal: %s', (message) => {
    expect(windowExceeded(new Error(message))).toBe(false);
  });

  it('counts as half of what was sent from then on, for that model alone', () => {
    const windows = new LearnedWindows();
    expect(windows.of('a', 400_000)).toBe(400_000);
    windows.learn('a', 400_000, SENT, new Error('context_length_exceeded'));
    expect(windows.of('a', 400_000)).toBe(120_000);
    expect(windows.of('b', 400_000)).toBe(400_000);
    expect(windows.of('a', 32_768)).toBe(32_768);
  });

  it('takes the window the provider names where that is less, with room for the estimate', () => {
    const windows = new LearnedWindows();
    windows.learn('a', 400_000, SENT, new Error('maximum context length is 65,536 tokens, you sent 210000'));
    expect(windows.of('a', 400_000)).toBe(49_152);
  });

  it('never grows', () => {
    const windows = new LearnedWindows();
    windows.learn('a', 400_000, { ...SENT, totalTokens: 20_000 }, new Error('context_length_exceeded'));
    windows.learn('a', 400_000, SENT, new Error('context_length_exceeded'));
    expect(windows.of('a', 400_000)).toBe(30_000);
  });
});
