import { PANEL_DOC_KIND, panelIdOfKey, panelTabKey } from './panel-tab-key';

describe('panel tab keys (req-853)', () => {
  it('names a panel by its widget id and reads it back', () => {
    expect(PANEL_DOC_KIND).toBe('panel');
    expect(panelTabKey('assistant')).toBe('panel://assistant');
    expect(panelIdOfKey(panelTabKey('find'))).toBe('find');
  });

  it('reads no panel from a document key, an empty id or nothing', () => {
    expect(panelIdOfKey('v-main::daily/2026-12-12.md')).toBeNull();
    expect(panelIdOfKey('settings://')).toBeNull();
    expect(panelIdOfKey('panel://')).toBeNull();
    expect(panelIdOfKey(null)).toBeNull();
    expect(panelIdOfKey(undefined)).toBeNull();
  });
});
