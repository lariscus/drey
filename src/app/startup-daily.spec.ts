import { opensDailyNote, type StartupDailyInput } from './startup-daily';

describe('the daily note at start (D-332)', () => {
  const NOTHING: StartupDailyInput = { restored: false, openedFromOs: 0, shownTabs: new Set(), openKeys: [], enabled: true };

  it('opens when nothing stands in front and the setting is on', () => {
    expect(opensDailyNote(NOTHING)).toBe(true);
    expect(opensDailyNote({ ...NOTHING, enabled: false })).toBe(false);
  });

  it('a restored session or a file the launch opened keeps the front', () => {
    expect(opensDailyNote({ ...NOTHING, restored: true })).toBe(false);
    expect(opensDailyNote({ ...NOTHING, openedFromOs: 1 })).toBe(false);
  });

  it('a tab he opened while the window came back keeps the front; a document no pane shows does not', () => {
    expect(opensDailyNote({ ...NOTHING, shownTabs: new Set(['v1::b.md']), openKeys: ['v1::b.md'] })).toBe(false);
    expect(opensDailyNote({ ...NOTHING, shownTabs: new Set(), openKeys: ['v1::b.md'] })).toBe(true);
  });
});
