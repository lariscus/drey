import { describe, expect, it } from 'vitest';
import { visibleArgs, visibleLine, visibleText } from './visible-text';

describe('text shown in a question to the owner', () => {
  it('writes out what turns the direction, controls the line or has no shape, and leaves the rest', () => {
    expect(visibleLine('invoice\u202egnp.exe\u200b\r\nok')).toBe('invoice\\u202egnp.exe\\u200b\\nok');
    expect(visibleText('a\tb\r\nc\rd\u{e0041}')).toBe('a\tb\nc\\u000dd\\u{e0041}');
    expect(visibleText('Größe 👩\u200d💻')).toBe('Größe 👩\u200d💻');
  });

  it.each(['\u00ad', '\u034f', '\u115f', '\u3164', '\ufe00', '\uffa0', '\ufff9', '\u{e0100}', 'a\u200d', 'a\ufe0f', '👍\ufe0f\ufe0f', '👍\u200d'])('writes out %j', (text) => {
    expect(visibleText(text)).toContain('\\u');
  });

  it.each(['❤️', '👍🏽', '👩🏽\u200d💻', '🏳️\u200d🌈', '❤️\u200d🔥', '1️⃣', '🇩🇪', '🏴\u{e0067}\u{e0062}\u{e0073}\u{e0063}\u{e0074}\u{e007f}', 'می\u200cخواهم', 'क्\u200dष'])('leaves %s as it is', (text) => {
    expect(visibleText(text)).toBe(text);
  });

  it('shows the lines of an argument, and no text of one passes for a second argument', () => {
    expect(visibleArgs({ order: 'first\nsecond",\n  "safe": "yes\u202e', path: 'C:\\new' })).toBe(
      '{\n  "order": "first\n    second\\",\n      \\"safe\\": \\"yes\\u202e",\n  "path": "C:\\\\new"\n}',
    );
  });
});
