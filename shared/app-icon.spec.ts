import { describe, expect, it } from 'vitest';
import { appIconStem, appIconVariant } from './app-icon';
import { DARK_THEME, LIGHT_THEME, SYSTEM_THEME } from './app-config';

describe('appIconVariant', () => {
  it('keeps the default mark for every theme, known or not (req-500)', () => {
    for (const id of [SYSTEM_THEME, DARK_THEME, LIGHT_THEME, 'cyberpunk', '', 'no-such-theme']) {
      expect(appIconVariant(id)).toBe('default');
    }
  });
});

describe('appIconStem', () => {
  it('names the files make-icon.mjs writes', () => {
    expect(appIconStem('default')).toBe('icon');
  });
});
