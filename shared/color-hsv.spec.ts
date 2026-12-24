import { describe, expect, it } from 'vitest';
import { hexToHsv, hsvToHex, normalizeHex } from './color-hsv';

describe('color-hsv', () => {
  it('normalizes hex input', () => {
    expect(normalizeHex('#ABCDEF')).toBe('#abcdef');
    expect(normalizeHex('fa0')).toBe('#ffaa00');
    expect(normalizeHex('#12345')).toBeNull();
    expect(normalizeHex('red')).toBeNull();
  });

  it('reads primaries and greys', () => {
    expect(hexToHsv('#ff0000')).toEqual({ h: 0, s: 1, v: 1 });
    expect(hexToHsv('#00ff00').h).toBe(120);
    expect(hexToHsv('#0000ff').h).toBe(240);
    expect(hexToHsv('#808080').s).toBe(0);
    expect(hexToHsv('#000000')).toEqual({ h: 0, s: 0, v: 0 });
  });

  it('round-trips every preset-like colour', () => {
    for (const hex of ['#c96442', '#7d8f6e', '#6e83a0', '#8b7fa8', '#ffffff', '#000000', '#4f9a90']) {
      expect(hsvToHex(hexToHsv(hex))).toBe(hex);
    }
  });

  it('clamps out-of-range values', () => {
    expect(hsvToHex({ h: 360, s: 2, v: 2 })).toBe('#ff0000');
    expect(hsvToHex({ h: -120, s: 1, v: 1 })).toBe('#0000ff');
  });
});
