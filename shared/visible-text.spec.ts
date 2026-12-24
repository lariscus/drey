import { describe, expect, it } from 'vitest';
import { visibleArgs, visibleLine, visibleText } from './visible-text';

describe('text shown in a question to the owner', () => {
  it('writes out what turns the direction, controls the line or has no shape, and leaves the rest', () => {
    expect(visibleLine('invoice\u202egnp.exe\u200b\r\nok')).toBe('invoice\\u202egnp.exe\\u200b\\nok');
    expect(visibleText('a\tb\r\nc\rd\u{e0041}')).toBe('a\tb\nc\\u000dd\\u{e0041}');
    expect(visibleText('Größe 👩\u200d💻')).toBe('Größe 👩\u200d💻');
  });

  it('shows the lines of an argument, and no text of one passes for a second argument', () => {
    expect(visibleArgs({ order: 'first\nsecond",\n  "safe": "yes\u202e', path: 'C:\\new' })).toBe(
      '{\n  "order": "first\n    second\\",\n      \\"safe\\": \\"yes\\u202e",\n  "path": "C:\\\\new"\n}',
    );
  });
});
