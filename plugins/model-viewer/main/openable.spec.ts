import { describe, expect, it } from 'vitest';
import { mayOpenInDefault } from './openable';

describe('mayOpenInDefault', () => {
  it('takes the default info-card kinds until Settings changes the list', () => {
    expect(mayOpenInDefault('a.blend', undefined)).toBe(true);
    expect(mayOpenInDefault('a.blend', ['.dwg'])).toBe(false);
  });

  it('refuses a stream name on Windows, where the file before the colon is what runs', () => {
    expect(mayOpenInDefault('a.exe:b.glb', undefined, 'win32')).toBe(false);
    expect(mayOpenInDefault('12:30.glb', undefined, 'linux')).toBe(true);
  });
});
