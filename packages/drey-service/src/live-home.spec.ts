import { describe, expect, it } from 'vitest';
import { liveHomeOf } from './live-home';

/** req-1012: a service started without the mark still knows that it runs from a live build. */
describe('liveHomeOf', () => {
  it('a service finds its live home from the mark, else from the build folder it runs from', () => {
    const isHome = (dir: string): boolean => dir === 'E:\\projects\\Drey-live';
    expect(liveHomeOf({ DREY_LIVE_HOME: 'D:/live' }, 'E:\\projects\\Drey-live\\builds\\abc123456', isHome)).toBe('D:/live');
    expect(liveHomeOf({}, 'E:\\projects\\Drey-live\\builds\\abc123456', isHome)).toBe('E:\\projects\\Drey-live');
    expect(liveHomeOf({}, 'E:\\projects\\Drey-desktop-integration', isHome)).toBeNull();
    expect(liveHomeOf({}, 'E:\\other\\builds\\abc123456', isHome)).toBeNull();
  });
});
