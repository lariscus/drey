import { describe, expect, it } from 'vitest';
import { TurnClock } from './turn-clock';

describe('TurnClock (req-423)', () => {
  it('spans the first to the last reasoning delta and the first to the last tool event', () => {
    let now = 1000;
    const clock = new TurnClock(() => now);
    clock.reasoning();
    now = 4200;
    clock.reasoning();
    now = 5000;
    clock.tool();
    now = 11_000;
    clock.tool();
    expect(clock.spans()).toEqual({ thinkingMs: 3200, toolsMs: 6000 });
  });

  it('leaves out a phase that never ran', () => {
    const clock = new TurnClock(() => 7);
    expect(clock.spans()).toEqual({});
    clock.tool();
    expect(clock.spans()).toEqual({ toolsMs: 0 });
  });
});
