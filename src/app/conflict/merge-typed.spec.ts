import { mergeTyped } from '.';

describe('mergeTyped', () => {
  it.each([
    ['a typed line that stands elsewhere in the base too', 'yes\nfoo\n', 'yes\nfoo\nturn\n', 'yes\nfoo\nyes\n', 'yes\nfoo\nturn\nyes\n'],
    ['a line of the file that stands elsewhere in the base too', 'ok\nfoo\n', 'ok\nfoo\nok\n', 'ok\nfoo\ntyped\n', 'ok\nfoo\nok\ntyped\n'],
    ['a turn cut from the file does not come back', 'turn 1\nturn 2\n', 'turn 1\n', 'turn 1\nturn 2\ntyped\n', 'turn 1\ntyped\n'],
    ['each side changed another place', 'a\nb\nc\n', 'a\nb\nc\nturn\n', 'A\nb\nc\n', 'A\nb\nc\nturn\n'],
    ['both put lines at the same place: the file first', 'a\nz\n', 'a\nturn\nz\n', 'a\ntyped\nz\n', 'a\nturn\ntyped\nz\n'],
    ['the last line edited, a turn after it', 'a\nasked\n', 'a\nasked\nturn\n', 'a\nasked more\n', 'a\nasked more\nturn\n'],
    ['the file deleted what was edited: the edit stays', 'a\nb\nc\n', 'a\nc\n', 'a\nB\nc\n', 'a\nB\nc\n'],
    ['the tab deleted what the file edited: the edit stays', 'a\nb\nc\n', 'a\nB\nc\n', 'a\nc\n', 'a\nB\nc\n'],
    ['a longer deletion around an edit', 'a\nb\nc\nd\n', 'a\nd\n', 'a\nb\nC\nd\n', 'a\nC\nd\n'],
    ['blank lines are lines', 'a\n\nb\n', 'a\n\nb\n\nturn\n', 'a\n\n\nb\n', 'a\n\n\nb\n\nturn\n'],
    ['no newline at the end', 'a', 'a\nturn', 'a typed', 'a typed\nturn'],
    ['the file ends in a newline now', 'a', 'a\nturn\n', 'b\na', 'b\na\nturn\n'],
    ['the file already has the typed line', 'a\n', 'a\ntyped\nturn\n', 'a\ntyped\n', 'a\ntyped\nturn\n'],
    ['the start is not known: nothing twice', '', 'a\nb\nturn\n', 'a\nb\ntyped\n', 'a\nb\nturn\ntyped\n'],
    ['everything deleted, a turn written', 'a\n', 'a\nturn\n', '', 'turn\n'],
  ])('%s', (_name, base, disk, mine, merged) => {
    expect(mergeTyped(base, disk, mine)).toBe(merged);
  });

  /** A small seeded generator: the same 3000 cases on every run. */
  function random(seed: number): (below: number) => number {
    let state = seed;
    return (below) => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return Math.floor((state / 2147483648) * below);
    };
  }

  it('holds every line either side put in, in its order, and none of those taken out', () => {
    const pick = random(7);
    const words = ['yes', 'ok', '', 'foo'];
    const text = (lines: readonly string[]): string => lines.map((line) => `${line}\n`).join('');
    /** `repeats`: some of the lines put in stand elsewhere already. */
    const insert = (lines: readonly string[], tag: string, repeats = true): string[] => {
      const next = [...lines];
      for (let n = pick(4); n >= 0; n--) {
        next.splice(pick(next.length + 1), 0, repeats && pick(2) === 0 ? words[pick(words.length)]! : `${tag}${n}`);
      }
      return next;
    };
    const inOrder = (part: readonly string[], whole: readonly string[]): boolean => {
      let at = 0;
      for (const line of whole) {
        at += at < part.length && part[at] === line ? 1 : 0;
      }
      return at === part.length;
    };
    for (let run = 0; run < 3000; run++) {
      const base = Array.from({ length: 1 + pick(6) }, (_, n) => (pick(3) === 0 ? `own ${n}` : words[pick(words.length)]!));
      const disk = insert(base, 'disk');
      const mine = insert(base, 'mine');
      const merged = mergeTyped(text(base), text(disk), text(mine)).slice(0, -1).split('\n');
      const seen = JSON.stringify({ base, disk, mine, merged });
      expect(inOrder(disk, merged), seen).toBe(true);
      expect(inOrder(mine, merged), seen).toBe(true);

      // The same with a line of the base taken out by each side: lines written once in the base are gone for good.
      const without = (lines: readonly string[]): string[] => lines.filter((_, n) => n !== pick(lines.length));
      const [cutDisk, cutMine] = [insert(without(base), 'disk', false), insert(without(base), 'mine', false)];
      const cut = mergeTyped(text(base), text(cutDisk), text(cutMine)).split('\n');
      const story = JSON.stringify({ base, cutDisk, cutMine, cut });
      if (cutDisk.join() !== base.join() && cutMine.join() !== base.join()) {
        expect([...cutDisk, ...cutMine].filter((line) => /^(disk|mine)/.test(line) && !cut.includes(line)), story).toEqual([]);
        expect(base.filter((line) => line.startsWith('own') && !(cutDisk.includes(line) && cutMine.includes(line)) && cut.includes(line)), story).toEqual([]);
      }
    }
  });

  describe('in the frontmatter', () => {
    const note = (head: readonly string[], body: string): string => `---\n${head.map((line) => `${line}\n`).join('')}---\n${body}\n`;
    const base = note(['title: Old', 'updated: 1', 'tags:', '  - a'], 'x');

    it('a line only the tab changed is the tab\'s, one the file changed is the file\'s, each key once', () => {
      const disk = note(['title: Old', 'updated: 2', 'tags:', '  - a'], 'x\nturn');
      const mine = note(['title: My title', 'updated: 3', 'tags:', '  - a', '  - b'], 'x\ntyped');
      expect(mergeTyped(base, disk, mine)).toBe(note(['title: My title', 'updated: 2', 'tags:', '  - a', '  - b'], 'x\nturn\ntyped'));
    });

    it('a key one side added stays, one the tab removed goes', () => {
      const disk = note(['title: Old', 'updated: 1', 'session: s', 'tags:', '  - a'], 'x');
      expect(mergeTyped(base, disk, note(['title: Old', 'updated: 1', 'mood: good'], 'x'))).toBe(note(['title: Old', 'updated: 1', 'session: s', 'mood: good'], 'x'));
    });

    it('a Private read either side holds is never lost', () => {
      const marked = note(['title: Old', 'readPrivate: true'], 'x');
      const plain = note(['title: Old'], 'x');
      const turn = note(['title: Old'], 'x\nturn');
      const markedTurn = note(['title: Old', 'readPrivate: true'], 'x\nturn');
      expect(mergeTyped(plain, markedTurn, note(['title: Mine'], 'x'))).toContain('readPrivate: true\n');
      expect(mergeTyped(marked, markedTurn, note(['title: Old'], 'x\ntyped'))).toContain('readPrivate: true\n');
      expect(mergeTyped(marked, markedTurn, note(['title: Old', 'readPrivate: false'], 'x'))).toContain('readPrivate: true\n');
      expect(mergeTyped(marked, turn, note(['title: Mine', 'readPrivate: true'], 'x'))).toContain('readPrivate: true\n');
      expect(mergeTyped(marked, markedTurn, 'x\ntyped\n')).toBe(note(['readPrivate: true'], 'x\nturn\ntyped'));
    });

    it('a line typed under a key the file changed stays, and so does a key still being typed', () => {
      const disk = note(['title: Old', 'updated: 2', 'tags:', '  - a', '  - file'], 'x\nturn');
      const mine = note(['title: Old', 'updated: 1', 'moo', 'tags:', '  - a', '  - typed', '# why'], 'x');
      expect(mergeTyped(base, disk, mine)).toBe(note(['title: Old', 'updated: 2', 'moo', 'tags:', '  - a', '  - file', '  - typed', '# why'], 'x\nturn'));
      const same = note(['title: Old', 'updated: 2', 'tags:', '  - a', '  - b'], 'x');
      expect(mergeTyped(base, same, note(['title: Old', 'updated: 1', 'tags:', '  - a', '  - b', '  - c'], 'x'))).toBe(
        note(['title: Old', 'updated: 2', 'tags:', '  - a', '  - b', '  - c'], 'x'),
      );
    });

    it('a key the file took out comes back whole when the tab typed into it, and under a Private read lines stay too', () => {
      const without = note(['title: Old', 'updated: 2'], 'x');
      expect(mergeTyped(base, without, note(['title: Old', 'updated: 1', 'tags:', '  - a', '  - b'], 'x'))).toBe(
        note(['title: Old', 'updated: 2', 'tags:', '  - a', '  - b'], 'x'),
      );
      const plain = note(['title: Old', 'readPrivate: false'], 'x');
      expect(mergeTyped(plain, note(['title: Old', 'readPrivate: true'], 'x'), note(['title: Old', 'readPrivate: false', 'moo'], 'x'))).toBe(
        note(['title: Old', 'readPrivate: true', 'moo'], 'x'),
      );
    });

    describe('with a fence missing on one side for a moment', () => {
      const chat = note(['title: Old', 'updated: 1', 'readPrivate: true'], 'x\n\n---\n\ny');
      const turned = note(['title: Old', 'updated: 2', 'readPrivate: true'], 'x\n\n---\n\ny\nturn');
      const merged = note(['title: Old', 'updated: 2', 'readPrivate: true'], 'x\n\n---\n\ny\nturn');
      const [opening, closing] = [chat.slice(4), chat.replace('true\n---\n', 'true\n')];

      it.each([
        ['the opening one', opening, merged],
        ['the closing one, a line of dashes below', closing, merged],
        ['the closing one, half typed', chat.replace('true\n---\n', 'true\n--\n'), merged.replace('true\n', 'true\n--\n')],
        ['the opening one, half typed', chat.replace('---\n', '--\n'), merged.replace('true\n', 'true\n--\n')],
        ['the closing one, and text typed', closing.replace('y\n', 'y typed\n'), merged.replace('y\n', 'y typed\n')],
        ['none, but text typed above', `typed\n${chat}`, merged.replace('x\n', 'typed\nx\n')],
      ])('%s in the tab', (_name, mine, expected) => {
        expect(mergeTyped(chat, turned, mine)).toBe(expected);
      });

      it.each([
        ['the opening one', turned.slice(4)],
        ['the closing one', turned.replace('true\n---\n', 'true\n')],
      ])('%s in the file', (_name, disk) => {
        expect(mergeTyped(chat, disk, chat.replace('y\n', 'y typed\n'))).toBe(merged.replace('y\n', 'y typed\n'));
      });

      it('a frontmatter one side took out whole is gone, without a Private read in it', () => {
        expect(mergeTyped(note(['title: Old'], 'x'), note(['title: Old'], 'x\nturn'), 'x\ntyped\n')).toBe('x\nturn\ntyped\n');
        expect(mergeTyped(note(['title: Old'], 'x'), 'x\nturn\n', note(['title: Old'], 'x\ntyped'))).toBe('x\nturn\ntyped\n');
      });
    });
  });
});

describe('mergeTyped: a closing line with blanks after it', () => {
  const note = (line: string, fence = '--- ', eol = '\n'): string => ['---', 'kind: chat', 'updated: 1', fence, 'Intro', line, '', '---', 'More', ''].join(eol);

  it('ends the frontmatter there, so what is typed below is merged as text', () => {
    expect(mergeTyped(note('note: one'), note('note: disk'), note('note: typed'))).toBe(
      ['---', 'kind: chat', 'updated: 1', '--- ', 'Intro', 'note: disk', 'note: typed', '', '---', 'More', ''].join('\n'),
    );
  });

  it('settles the keys of a CRLF note one by one and keeps its endings', () => {
    const base = note('text', '---', '\r\n');
    expect(mergeTyped(base, base.replace('updated: 1', 'updated: 2'), base.replace('updated: 1', 'updated: 3'))).toBe(base.replace('updated: 1', 'updated: 2'));
  });
});
