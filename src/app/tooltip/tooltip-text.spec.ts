import { describe, expect, it } from 'vitest';
import { parseTooltip } from './tooltip-text';

describe('parseTooltip', () => {
  it('takes a trailing shortcut out of the title', () => {
    expect(parseTooltip('Bold (Ctrl+B)')).toEqual({ name: 'Bold', shortcut: 'Ctrl+B' });
    expect(parseTooltip('Rename (F2)')).toEqual({ name: 'Rename', shortcut: 'F2' });
  });

  it('leaves other parentheses in the name', () => {
    expect(parseTooltip('Open the file (in a new tab)')).toEqual({ name: 'Open the file (in a new tab)', shortcut: null });
    expect(parseTooltip('Save')).toEqual({ name: 'Save', shortcut: null });
  });

  it('lets an explicit shortcut win', () => {
    expect(parseTooltip('Bold', 'Mod+B')).toEqual({ name: 'Bold', shortcut: 'Mod+B' });
  });
});

describe('parseTooltip with the host chord format', () => {
  it('reads a space-separated chord as a shortcut too', () => {
    expect(parseTooltip('Go back (Alt Left)')).toEqual({ name: 'Go back', shortcut: 'Alt Left' });
    expect(parseTooltip('Toggle line numbers (Ctrl G)')).toEqual({ name: 'Toggle line numbers', shortcut: 'Ctrl G' });
  });
});
