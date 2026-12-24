import { describe, expect, it } from 'vitest';
import { withoutLiveMarks } from './live-marks';

/** req-1012, fix round item 5: a test's Drey is never one of the owner's live builds. */
describe('withoutLiveMarks', () => {
  it('drops the three live marks and keeps everything else', () => {
    const env = { PATH: 'C:/bin', DREY_LIVE_HOME: 'E:/live', DREY_LIVE_BUILD: 'aaaaaaaaa', Drey_Live_Trial: 'aaaaaaaaa', DREY_SERVICE_TRAY: 'off' };
    expect(withoutLiveMarks(env)).toEqual({ PATH: 'C:/bin', DREY_SERVICE_TRAY: 'off' });
  });
});
