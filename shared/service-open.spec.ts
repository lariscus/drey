import { describe, expect, it } from 'vitest';
import { openArgument, openTargetOf, withoutOpenTarget } from './service-open';

const read = (...args: string[]) => openTargetOf(['drey.exe', ...args]);

describe('what a notification opens, on the command line', () => {
  it.each(['ws-1/T-0042', 'a b "c" & --drey-service-window', 'Größe: 100 % / 日本語 😀', 'x'.repeat(200), '語'.repeat(200)])('takes %s there and back in one argument', (open) => {
    const arg = openArgument({ part: 'notes', open })!;
    expect(arg).toMatch(/^--drey-open=[!-~]+$/);
    expect(read('--other', arg, 'note.md')).toEqual({ part: 'notes', open });
  });

  it('writes none for a word or a part that is not usable', () => {
    for (const target of [{ part: 'notes', open: '' }, { part: 'notes', open: 'x'.repeat(201) }, { part: 'notes', open: 'a\nb' }, { part: 'notes', open: '\ud800' }, { part: '../x', open: 'a' }]) {
      expect(openArgument(target)).toBeNull();
    }
  });

  it.each([
    [[]],
    [['--drey-open', 'notes:a']],
    [['--drey-open=notes']],
    [['--drey-open=notes:']],
    [['--drey-open=:a']],
    [['--drey-open=Notes:a']],
    [['--drey-open=../notes:a']],
    [['--drey-open=notes:a:b']],
    [['--drey-open=notes:a b']],
    [['--drey-open=notes:%']],
    [['--drey-open=notes:%ff']],
    [['--drey-open=notes:a%0Ab']],
    [['--drey-open=notes:a%00']],
    [[`--drey-open=notes:${'x'.repeat(201)}`]],
    [[`--drey-open=${'n'.repeat(65)}:a`]],
    [['--drey-open=notes:a', '--drey-open=notes:b']],
  ])('reads nothing from %j', (args) => {
    expect(read(...args)).toBeNull();
  });

  it('a Drey that starts itself again does not open it a second time', () => {
    expect(withoutOpenTarget(['app', '--drey-open=notes:a', 'x.md'])).toEqual(['app', 'x.md']);
  });
});
