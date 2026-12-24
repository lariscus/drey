import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Motion rules of the chrome (req-414, board Polish 3): short, ease-out, no bounce, instant under reduced motion. */
const styles = readFileSync(join(__dirname, '..', 'src', 'styles.css'), 'utf8');

describe('motion tokens', () => {
  const token = (name: string): number => Number(new RegExp(`--${name}:\\s*(\\d+)ms`).exec(styles)?.[1]);

  it('are the board durations, none over 200 ms', () => {
    expect([token('dur-press'), token('dur-menu'), token('dur-fold'), token('dur-toast'), token('dur-dialog')]).toEqual([
      100, 140, 160, 160, 180,
    ]);
  });

  it('use an ease-out curve that does not overshoot', () => {
    const curve = /--ease-out:\s*cubic-bezier\(([^)]+)\)/.exec(styles)?.[1];
    const [, y1, , y2] = (curve ?? '').split(',').map(Number);
    expect(curve).toBeDefined();
    expect(y1).toBeGreaterThanOrEqual(0);
    expect(y2).toBeLessThanOrEqual(1);
  });

  it('are switched off under prefers-reduced-motion', () => {
    expect(styles).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\{[^}]*animation-duration: 0\.01ms !important/s);
    expect(styles).toMatch(/transition-duration: 0\.01ms !important/);
  });
});
