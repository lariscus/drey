import { describe, expect, it } from 'vitest';
import { DARK_THEME, DEFAULT_APP_CONFIG, LIGHT_THEME, SYSTEM_THEME, WASHI_THEME } from '../../../../shared/app-config';
import { THEME_CATALOG, resolveMode, resolveTheme } from './theme-catalog';

describe('theme catalog (req-500)', () => {
  it('offers System, Dark, Light and Washi, in that order', () => {
    expect(THEME_CATALOG.map((e) => e.id)).toEqual([SYSTEM_THEME, DARK_THEME, LIGHT_THEME, WASHI_THEME]);
  });

  it('draws Washi as a palette on the Light mode, whatever the operating system asks for (req-974)', () => {
    const washi = resolveTheme(WASHI_THEME);
    expect(washi.palette).toBe('washi');
    expect(resolveMode(washi, true)).toBe('light');
    expect(THEME_CATALOG.filter((e) => e.palette !== null).map((e) => e.id)).toEqual([WASHI_THEME]);
  });

  it('starts a fresh install on System', () => {
    expect(DEFAULT_APP_CONFIG.appearance.theme).toBe(SYSTEM_THEME);
  });

  it('falls back to System for every retired or unknown id', () => {
    for (const id of ['anthrazit', 'drey', 'cyberpunk', 'github-light', 'dracula', '', 'does-not-exist']) {
      expect(resolveTheme(id).id, id).toBe(SYSTEM_THEME);
    }
    expect(resolveTheme(LIGHT_THEME).id).toBe(LIGHT_THEME);
  });

  it('lets System follow the operating system and fixes Dark and Light', () => {
    expect(resolveMode(resolveTheme(SYSTEM_THEME), true)).toBe('dark');
    expect(resolveMode(resolveTheme(SYSTEM_THEME), false)).toBe('light');
    expect(resolveMode(resolveTheme(DARK_THEME), false)).toBe('dark');
    expect(resolveMode(resolveTheme(LIGHT_THEME), true)).toBe('light');
    expect(resolveMode(resolveTheme('cyberpunk'), false)).toBe('light');
  });
});
