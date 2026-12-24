import { describe, expect, it } from 'vitest';
import { onlyGrew } from './shape-growth';

describe('a shape that only took on more', () => {
  it.each([
    ['(a: string): void', '(a: string, b?: number): void'],
    ['{ a: string; }', '{ a: string; b: number; }'],
    ['{ a: string; } | { b: string; }', '{ a: string; } | { b: string; c?: string; }'],
    ['{ open(path: string, opts?: { x?: 1; }): void; }', '{ open(path: string, opts?: { x?: 1; y?: 2; }): void; close(): void; }'],
    ["{ kind: 'a;b{'; }", "{ kind: 'a;b{'; c: string; }"],
  ])('%s to %s', (before, after) => {
    expect(onlyGrew(before, after)).toBe(true);
  });

  it.each([
    ['(a: string): void', '(a: string, b: number): void'],
    ['(a: string): void', '(a: string, b?: number): string'],
    ['{ a: string; b: string; }', '{ a: string; }'],
    ['{ a: string; }', '{ a: number; }'],
    ['{ a: string; }', '{ a: string; } | { b: string; }'],
    ["{ tone?: 'a' | 'b'; }", "{ tone?: 'a' | 'b' | 'c'; }"],
    ['string', 'number'],
  ])('is not %s to %s', (before, after) => {
    expect(onlyGrew(before, after)).toBe(false);
  });
});
