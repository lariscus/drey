import { describe, expect, it } from 'vitest';
import { isNewerVersion, isPrerelease, isVersionSkipped, parseVersion } from './updates';

describe('parseVersion', () => {
  it('parses plain release versions', () => {
    expect(parseVersion('0.6.0')).toEqual({ numbers: [0, 6, 0], prerelease: [] });
    expect(parseVersion('1.20.3')).toEqual({ numbers: [1, 20, 3], prerelease: [] });
  });

  it('tolerates a leading v and surrounding blanks', () => {
    expect(parseVersion(' v0.7.1 ')).toEqual({ numbers: [0, 7, 1], prerelease: [] });
  });

  it('reads a development state', () => {
    expect(parseVersion('v0.10.0-dev.20261224.1')).toEqual({ numbers: [0, 10, 0], prerelease: ['dev', '20261224', '1'] });
    expect(isPrerelease('0.10.0-dev.20261224.1')).toBe(true);
    expect(isPrerelease('0.10.0')).toBe(false);
    expect(isPrerelease('nope')).toBe(true);
  });

  it('rejects what is no version', () => {
    expect(parseVersion('0.7')).toBeNull();
    expect(parseVersion('0.7.1-')).toBeNull();
    expect(parseVersion('latest')).toBeNull();
    expect(parseVersion('')).toBeNull();
  });
});

describe('isNewerVersion', () => {
  it('orders by major, minor, patch', () => {
    expect(isNewerVersion('0.6.0', '0.6.1')).toBe(true);
    expect(isNewerVersion('0.6.0', '0.7.0')).toBe(true);
    expect(isNewerVersion('0.6.0', '1.0.0')).toBe(true);
    expect(isNewerVersion('0.6.0', '0.6.0')).toBe(false);
    expect(isNewerVersion('0.10.0', '0.9.9')).toBe(false);
  });

  it('compares numerically, not lexically', () => {
    expect(isNewerVersion('0.9.0', '0.10.0')).toBe(true);
  });

  it('orders pre-releases as SemVer does, before the release they lead to', () => {
    const order = ['0.9.9', '0.10.0-dev', '0.10.0-dev.20261224.2', '0.10.0-dev.20261224.10', '0.10.0-dev.20270101.1', '0.10.0-rc.1', '0.10.0', '0.10.1-dev.1'];
    for (const [i, older] of order.entries()) {
      for (const [j, other] of order.entries()) {
        expect(isNewerVersion(older, other), `${older} -> ${other}`).toBe(j > i);
      }
    }
  });

  it('never reports a malformed candidate as newer', () => {
    expect(isNewerVersion('0.6.0', 'nope')).toBe(false);
    expect(isNewerVersion('nope', '0.7.0')).toBe(false);
  });
});

describe('isVersionSkipped', () => {
  it('is silent for exactly the skipped version', () => {
    expect(isVersionSkipped('0.7.0', '0.7.0')).toBe(true);
  });

  it('asks again for any other version', () => {
    expect(isVersionSkipped('0.7.1', '0.7.0')).toBe(false);
    expect(isVersionSkipped('0.7.0', null)).toBe(false);
    expect(isVersionSkipped('0.10.0-dev.20261224.2', '0.10.0-dev.20261224.1')).toBe(false);
    expect(isVersionSkipped('0.10.0', '0.10.0-dev.20261224.1')).toBe(false);
  });
});
