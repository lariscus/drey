import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { changesOn, comparePage, parseChange, sentenceOf, weaveChange, writeChange } from './index';

const textOf = (file: string): string => readFileSync(join(__dirname, file), 'utf8').replaceAll('\r\n', '\n');
const fixture = (name: string): string => textOf(`fixtures/${name}.md`);
const chapter = (...rows: readonly string[]): string => ['### Architecture change', ...rows].join('\n');
const kinds = (text: string): readonly string[] => parseChange(text).findings.map(({ kind, weight }) => `${weight} ${kind}`);

describe('parseChange', () => {
  // Three past changes of Drey: one adds components, one moves and removes some, one fits.
  it.each(['news-while-closed', 'search-in-the-core'])('reads %s, and its texts make the page that was committed', (name) => {
    const change = parseChange(fixture(`${name}.change`));
    expect(change.findings).toEqual([]);
    const [before, after] = [fixture(`${name}.before`), fixture(`${name}.after`)];
    const woven = weaveChange(change, () => before, () => before);
    expect(woven).toEqual({ woven: true, result: [{ path: change.pages[0]?.page, text: after }] });
    const page = comparePage('a.md', before, after);
    expect(changesOn(page).length).toBeGreaterThan(1);
    const wordsOf = (fate: 'new' | 'gone'): string => page.blocks.flatMap(({ cells }) => cells.flat()).filter((run) => run.fate !== fate).map(({ text }) => text).join('').replace(/\s/g, '');
    const plain = (text: string): string => comparePage('a.md', text, text).blocks.flatMap(({ cells }) => cells.flat()).map(({ text: words }) => words).join('').replace(/\s/g, '');
    expect(wordsOf('gone')).toBe(plain(after));
    expect(wordsOf('new')).toHaveLength(plain(before).length);
  });

  it.each(['news-while-closed', 'search-in-the-core', 'crowded-header'])('writes %s so that the same is read again', (name) => {
    const withoutLines = (text: string): unknown => JSON.parse(JSON.stringify(parseChange(text), (key, value: unknown) => (key === 'line' ? 0 : value)));
    const text = fixture(`${name}.change`);
    expect(withoutLines(writeChange(parseChange(text)))).toEqual(withoutLines(text));
  });

  it('needs only a reason for what fits', () => {
    expect(parseChange(fixture('crowded-header.change'))).toMatchObject({ verdict: 'fits', findings: [] });
    expect(kinds(chapter('- verdict: fits'))).toEqual(['refused no_why']);
    expect(kinds(chapter('- verdict: fits', '- why: x', '- gone: A'))).toEqual(['refused fits_with_items']);
  });

  it('reads the examples of its description', () => {
    const examples = [...textOf('../../specs/architecture-change.md').matchAll(/^```markdown\n([\s\S]*?)^```$/gm)].map(([, example = '']) => parseChange(example));
    expect(examples.map(({ verdict, findings }) => [verdict, findings])).toEqual([['changes', []], ['fits', []]]);
  });

  it('refuses an unknown key by its name', () => {
    const { findings } = parseChange(chapter('- verdict: changes', '- why: x', '- change: A: x', '- move: A to b'));
    expect(findings.map(sentenceOf)).toEqual(['The key "move" is not known.']);
  });

  it('reads what only the form is wrong of, and says so', () => {
    const change = parseChange(chapter('* **Verdict:** changes.', '- why: x', 'goes on', '- change: `A.b`: x', '', 'More words.'));
    expect(change).toMatchObject({ verdict: 'changes', why: 'x goes on', changed: [{ target: 'A.b', text: 'x' }] });
    expect(change.findings.map(({ kind, weight, line }) => [kind, weight, line])).toEqual([['loose_form', 'noted', 2], ['loose_form', 'noted', 5], ['unread_text', 'noted', 7]]);
  });

  it('reads names, channels, files and text with a semicolon', () => {
    const change = parseChange(chapter('- verdict: changes', '- why: x', '- new: A in src/a/; decides: one; two; not: three', '- new: B.c: four', '- change: note:save: five', '- change: plugin in plugins/a/index.ts: six', '- decision: new: seven'));
    expect(change).toMatchObject({
      newComponents: [{ name: 'A', folder: 'src/a', decides: 'one; two', doesNotDecide: 'three' }],
      newMembers: [{ target: 'B.c', text: 'four' }],
      changed: [{ target: 'note:save', text: 'five' }, { target: 'plugin', file: 'plugins/a/index.ts', text: 'six' }],
      decisions: [{ id: '', stance: 'new', text: 'seven' }],
      findings: [],
    });
  });

  it.each([
    ['no chapter', '# T', 'no_chapter'],
    ['a line that says something without a key', chapter('- verdict: changes', '- why: x', '- A goes'), 'unreadable'],
    ['page texts without their end, as when an answer was cut off', chapter('- verdict: changes', '- why: x', '<!-- page: a.md -->', '## A', 'x'), 'no_end'],
    ['a code block that is not closed', chapter('- verdict: changes', '- why: x', '<!-- page: a.md -->', '## A', '```', 'x', '<!-- end of pages -->'), 'open_fence'],
    ['a path out of the project', chapter('- verdict: changes', '- why: x', '<!-- page: ../a.md; gone -->', '<!-- end of pages -->'), 'unreadable_page'],
    ['two sections in one text', chapter('- verdict: changes', '- why: x', '<!-- page: a.md -->', '## A', 'x', '## B', '<!-- end of pages -->'), 'two_sections'],
  ])('refuses %s', (_, text, kind) => {
    expect(kinds(text)).toContain(`refused ${kind}`);
  });
});
