import { describe, expect, it } from 'vitest';
import { windowsBuild } from './windows-build';

describe('the ConPTY build for xterm (req-601b)', () => {
  it('reads the build from os.release() on Windows only', () => {
    expect(windowsBuild('win32', '10.0.26200')).toBe(26200);
    expect(windowsBuild('linux', '6.8.0-45-generic')).toBeUndefined();
    expect(windowsBuild('win32', 'odd')).toBeUndefined();
  });
});
