import { describe, expect, it } from 'vitest';
import { commandTextRefusal, judgePaste, MAX_COMMAND_LENGTH } from './typed-command';

const char = (code: number): string => String.fromCodePoint(code);

describe('the text of a command to type', () => {
  it.each(['npm run build', 'git commit -m "Größe: 3 €" && echo 完成', "Get-ChildItem | Where-Object { $_.Name -like '*.md' }", 'a'.repeat(MAX_COMMAND_LENGTH)])('takes %s', (command) => {
    expect(commandTextRefusal(command)).toBeNull();
  });

  it.each([
    ['LF', 0x0a, 'lines'],
    ['CR', 0x0d, 'lines'],
    ['vertical tab', 0x0b, 'lines'],
    ['form feed', 0x0c, 'lines'],
    ['NEL', 0x85, 'lines'],
    ['line separator', 0x2028, 'lines'],
    ['paragraph separator', 0x2029, 'lines'],
    ['NUL', 0x00, 'hidden'],
    ['Ctrl+C', 0x03, 'hidden'],
    ['backspace', 0x08, 'hidden'],
    ['tab', 0x09, 'hidden'],
    ['escape', 0x1b, 'hidden'],
    ['delete', 0x7f, 'hidden'],
    ['C1 control sequence introducer', 0x9b, 'hidden'],
    ['no-break space', 0xa0, 'hidden'],
    ['soft hyphen', 0xad, 'hidden'],
    ['Arabic letter mark', 0x61c, 'hidden'],
    ['zero width space', 0x200b, 'hidden'],
    ['zero width joiner', 0x200d, 'hidden'],
    ['right-to-left override', 0x202e, 'hidden'],
    ['right-to-left isolate', 0x2067, 'hidden'],
    ['blank braille', 0x2800, 'hidden'],
    ['Hangul filler', 0x3164, 'hidden'],
    ['variation selector', 0xfe0f, 'hidden'],
    ['byte order mark', 0xfeff, 'hidden'],
    ['private use', 0xe000, 'hidden'],
    ['tag letter', 0xe0061, 'hidden'],
    ['half a surrogate pair', 0xd800, 'hidden'],
  ])('refuses %s, inside and at the end', (_name, code, reason) => {
    expect(commandTextRefusal(`git${char(code)}status`)).toBe(reason);
    expect(commandTextRefusal(`git status${char(code)}`)).toBe(reason);
  });

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['a'.repeat(MAX_COMMAND_LENGTH + 1), 'long'],
  ])('refuses an empty and a very long one', (command, reason) => {
    expect(commandTextRefusal(command)).toBe(reason);
  });
});

describe('a paste', () => {
  it.each([
    ['git status', false, 'plain'],
    ['one two \u{1f469}\u200d\u{1f4bb}', false, 'plain'],
    ['a\nb', true, 'plain'],
    ['a\u001b[201~\rcalc\r', true, 'hidden'],
    ['\u000fgit', false, 'hidden'],
    ['a\nb\u202ec', false, 'hidden'],
    ['a\nb\u0003', false, 'hidden'],
    ['safe\fmore', false, 'hidden'],
    ['a\vb\n', false, 'hidden'],
    ['a\u0085b\nc', false, 'hidden'],
    ['a\u2028b', false, 'hidden'],
    ['a\u2029b\nc', false, 'hidden'],
  ])('%j, marked as one block %s: %s', (text, bracketed, kind) => {
    expect(judgePaste(text, bracketed).kind).toBe(kind);
  });

  it('runs line by line where nothing marks it, one line with its break too', () => {
    expect(judgePaste('del *\n', false)).toEqual({ kind: 'runs', lines: ['del *'] });
    expect(judgePaste('a\r\n\r\n\tb\rc', false)).toEqual({ kind: 'runs', lines: ['a', '', '\tb', 'c'] });
  });
});
