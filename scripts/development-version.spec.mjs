import { describe, expect, it } from 'vitest';
import { developmentVersion } from './development-version.mjs';

const state = { version: '0.9.0', released: true, committedAt: new Date('2026-12-24T23:30:00-05:00'), run: '57' };

describe('the version of a development state', () => {
  it('leads to the next release: a new minor once the version of package.json is out, that version before', () => {
    expect(developmentVersion(state)).toBe('0.10.0-dev.20261225.57');
    expect(developmentVersion({ ...state, version: '0.10.0', released: false })).toBe('0.10.0-dev.20261225.57');
  });

  it('is not made from a version that is none, or without a run', () => {
    expect(() => developmentVersion({ ...state, version: '0.10.0-dev.1.1' })).toThrow('not a release version');
    expect(() => developmentVersion({ ...state, run: undefined })).toThrow('usage');
  });
});
