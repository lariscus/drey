// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onDayChange } from './day-change';

describe('onDayChange', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 23, 23, 59, 30));
  });
  afterEach(() => vi.useRealTimers());

  it('tells once at midnight and no more the same day', () => {
    const listener = vi.fn();
    const stop = onDayChange(listener);
    vi.advanceTimersByTime(29_000);
    expect(listener).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(listener).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3_600_000);
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });

  it('after a sleep over midnight, the window coming back tells at once', () => {
    const listener = vi.fn();
    const stop = onDayChange(listener);
    vi.setSystemTime(new Date(2026, 11, 25, 8));
    window.dispatchEvent(new Event('focus'));
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    vi.setSystemTime(new Date(2026, 11, 26, 8));
    window.dispatchEvent(new Event('focus'));
    vi.advanceTimersByTime(120_000);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
