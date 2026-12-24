import { describe, expect, it } from 'vitest';
import { priceKeyOf, turnCostOf } from './model-prices';

describe('the model price table (D-210)', () => {
  it('prices the Claude 5 ids the Anthropic provider sends', () => {
    for (const model of ['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']) {
      expect(turnCostOf(model, { input: 1_000, output: 1_000, cacheRead: 0, cacheWrite: 0 })).not.toBeNull();
    }
  });

  it('prices Haiku 5.5 above 100K prompt tokens a request at its dearer tier (req-852)', () => {
    // 50K a request over two rounds: the low tier, 0.10 / 0.50.
    expect(turnCostOf('claude-haiku-5-5', { input: 100_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0, rounds: 2 })).toBe(0.51);
    // 200K in one request: 0.50 / 2.50.
    expect(turnCostOf('claude-haiku-5-5', { input: 200_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0, rounds: 1 })).toBe(2.6);
  });

  it('is null for an unknown model or a turn that counted nothing — never a guessed zero', () => {
    expect(turnCostOf('mystery', { input: 1_000, output: 1, cacheRead: 0, cacheWrite: 0 })).toBeNull();
    expect(turnCostOf('claude-sonnet-5-5', { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })).toBeNull();
    expect(priceKeyOf('anthropic/Claude-Sonnet-5-5')).toBe('claude-sonnet-5-5');
  });
});
