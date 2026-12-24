import { describe, expect, it } from 'vitest';
import FALLBACK from '../strings.en.json';
import { fill } from '../renderer/i18n';

describe('the plugin strings', () => {
  it('use named placeholders only, so the fallback can fill them', () => {
    for (const [key, text] of Object.entries(FALLBACK)) {
      expect(text, key).not.toMatch(/\{\w+,/);
    }
    expect(fill('{name} ran in {program}.', { name: 'a.py', program: 'Blender' })).toBe('a.py ran in Blender.');
    expect(fill('Missing file: {file}', {})).toBe('Missing file: {file}');
  });
});
