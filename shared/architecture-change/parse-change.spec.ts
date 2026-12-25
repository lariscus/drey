import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fencedLineFlags, maskFences } from '../markdown/fences';
import { changesOn, chapterOf, comparePage, parseChange, sentenceOf, weaveChange } from './index';

const textOf = (file: string): string => readFileSync(join(__dirname, file), 'utf8').replaceAll('\r\n', '\n');
const fixture = (name: string): string => textOf(`fixtures/${name}.md`);
const ASKS = '- asks: behaviour; missing: "Something is new about the parts here."';
/** With the line every change needs, before its first page line. */
function chapter(...rows: readonly string[]): string {
  const page = rows.findIndex((row) => row.startsWith('<!--'));
  const at = page < 0 ? rows.length : page;
  return ['### Architecture change', ...(rows[0]?.includes('changes') ? [...rows.slice(0, at), ASKS, ...rows.slice(at), '<!-- end of pages -->'] : rows)].join('\n');
}
const kinds = (text: string): readonly string[] => parseChange(text).findings.map(({ kind, weight }) => `${weight} ${kind}`);

/** Takes a text in as the chapter `## Plan`: headings of the second level outside of code blocks go down by one. */
function asChapter(text: string): string {
  const lines = text.split('\n');
  const fenced = fencedLineFlags(lines);
  const body = lines.map((line, i) => (!fenced[i] && line.startsWith('## ') ? `#${line}` : line)).join('\n').trim();
  const host = `# T\n\n## Plan\n\n${body}\n\n## Log\n\n- x\n`;
  const next = maskFences(host).indexOf('\n## ', host.indexOf('## Plan'));
  return host.slice(0, next + 1);
}
const pageText = (mark: string, text: string): string => chapter('- verdict: changes', '- why: x', mark, '```markdown', text, '```');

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

  it.each(['news-while-closed', 'search-in-the-core'])('reads %s the same out of a text that takes chapters in and moves their headings', (name) => {
    const text = fixture(`${name}.change`);
    const [alone, inHost] = [parseChange(text), parseChange(asChapter(`## Goal\n\nx\n\n${text.replace(/^# .*\n/, '')}`))];
    const withoutLine = ({ pages }: ReturnType<typeof parseChange>): unknown => pages.map(({ line: _, ...step }) => step);
    expect(inHost.findings).toEqual([]);
    expect(withoutLine(inHost)).toEqual(withoutLine(alone));
  });

  it('reads a page text with sections of the second level out of such a text', () => {
    const page = '## A\n\nx\n\n````md\n## Not one\n```\n````\n\n### B\n\ny';
    const text = asChapter(chapter('- verdict: changes', '- why: x', '', '<!-- page: a.md -->', '', '`````markdown', page, '`````', '').concat('\n\n## After\n\nz'));
    expect(text).toContain('\n### After');
    expect(parseChange(text)).toMatchObject({ findings: [], pages: [{ heading: '## A', text: page }] });
    expect(weaveChange(parseChange(text), () => '## A\n\nold\n', () => '## A\n\nold\n')).toMatchObject({ result: [{ text: `${page}\n` }] });
  });

  it('goes through long runs of one sign in no time', () => {
    const run = (sign: string): string => sign.repeat(200_000);
    const started = performance.now();
    parseChange(chapter('- verdict: changes', '- why: x', `- change: Saver in ${run('/')}x: y`, `- new: Saver in ${run('/')}x; decides: y`));
    expect(kinds(pageText(`<!-- page: a.md; was: ## ${run(' ')}x`, '## A'))).toContain('refused unreadable_page');
    weaveChange(parseChange(pageText(`<!-- page: a.md; was: ## ${'#'.repeat(1900)}x -->`, '## A')), () => `# ${run('#')}x`, () => `# ${run('#')}x`);
    expect(performance.now() - started).toBeLessThan(10_000);
  });

  it('gives exactly the text it reads as the chapter, and none out of two', () => {
    const rows = '- verdict: fits\n- why: x';
    const inHost = (heading: string, after: string): string => `# T\r\n\r\n${heading}\n${rows}\n\n${after}`;
    for (const heading of ['### Architecture change', '### Architecture change ###', '  ### architecture change', 'Architecture change\n---']) {
      const to = 4 + heading.split('\n').length;
      expect(chapterOf(inHost(heading, '## Log\n\nx\n'))).toEqual({ from: 2, to: to + 1, text: `${heading}\n${rows}` });
      expect(chapterOf(inHost(heading, '<!-- end of pages -->\n\n#### Log\n'))).toEqual({ from: 2, to: to + 2, text: `${heading}\n${rows}\n\n<!-- end of pages -->` });
    }
    const text = fixture('news-while-closed.change');
    const chapter = chapterOf(`${text}\nMore words.\n`);
    expect({ ...parseChange('text' in chapter ? `# ${parseChange(text).title}\n\n${chapter.text}` : ''), pages: [] }).toEqual({ ...parseChange(text), pages: [] });
    expect(chapterOf(inHost('### Architecture change', '### Architecture change\n'))).toMatchObject({ kind: 'two_chapters', line: 7 });
  });

  it('refuses a heading inside the chapter and says what to do', () => {
    const { findings } = parseChange(chapter('- verdict: fits', '- why: x', '', '#### What changes', '', '- new: Foo in src'));
    expect(findings.map(({ kind, line }) => [kind, line])).toEqual([['fits_with_items', 1], ['inner_heading', 5]]);
    expect(findings.map(sentenceOf).at(-1)).toContain('Take the heading out and leave its lines in the list');
    expect(kinds(chapter('- verdict: fits', '- why: x', '<!-- end of pages -->', '#### Log', '- x'))).toEqual(['noted after_end']);
  });

  it('needs only a reason for what fits', () => {
    expect(parseChange(fixture('crowded-header.change'))).toMatchObject({ verdict: 'fits', findings: [] });
    expect(kinds(chapter('- verdict: fits'))).toEqual(['refused no_why']);
    expect(kinds(chapter('- verdict: fits', '- why: x', '- gone: A'))).toEqual(['refused fits_with_items']);
    expect(kinds(chapter('- verdict: fits', '- why: x', '- decision: ADR-0001 replaced: x'))).toEqual(['refused fits_with_items']);
    expect(kinds(chapter('- verdict: changes', '- why: x', '- decision: new: x'))).not.toContain('refused changes_without_items');
    expect(kinds(chapter('- verdict: fits', '- why: x', '- decision: ADR-0001 fits: x'))).toEqual([]);
  });

  it('reads the examples of its description', () => {
    const examples = [...textOf('../../specs/architecture-change.md').matchAll(/^(`{3,})markdown\n([\s\S]*?)^\1$/gm)].map(([, , example = '']) => parseChange(example));
    expect(examples.map(({ verdict, findings }) => [verdict, findings])).toEqual([['changes', []], ['fits', []]]);
  });

  it('needs to know which sentence about the architecture becomes false or is missing', () => {
    const asks = (...lines: readonly string[]): ReturnType<typeof parseChange> => parseChange(['### Architecture change', '- verdict: changes', '- why: x', ...lines, '- change: A: x', '<!-- end of pages -->'].join('\n'));
    const says = (...lines: readonly string[]): readonly string[] => asks(...lines).findings.map(({ kind, weight }) => `${weight} ${kind}`);
    expect(asks('- asks: behaviour; false: "Only the `active` vault', '  is watched." in docs/a b.md', '- asks: Interface; missing: "A part offers a "tool" to agents."')).toMatchObject({
      findings: [],
      asks: [
        { about: 'behaviour', says: 'false', sentence: 'Only the `active` vault is watched.', page: 'docs/a b.md', line: 4 },
        { about: 'interface', says: 'missing', sentence: 'A part offers a "tool" to agents.', page: '', line: 6 },
      ],
    });
    expect(says()).toEqual(['refused changes_without_asks']);
    expect(kinds(chapter('- verdict: fits', '- why: x', ASKS))).toEqual(['refused fits_and_asks']);
    for (const wrong of ['- asks: speed; missing: "One two three four five."', '- asks: block; false: "One two three four five."', '- asks: block; false: "One two." in ../a.md', '- asks: block; missing: ""', '- asks: block']) {
      expect(says(wrong)).toEqual(['refused unreadable']);
    }
    expect(says('- asks: block; false: "a vault" in docs/a.md')).toEqual(['refused quotes_too_little']);
    for (const short of ['Four words are few.', 'It has no point at its end', 'This is one sentence. This is another one.']) {
      expect(says(`- asks: block; missing: "${short}"`)).toEqual(['refused no_sentence']);
    }
    expect(says('- asks: block; missing: "A program of others, e.g. Blender, can ask."')).toEqual([]);
  });

  it('refuses an unknown key by its name', () => {
    const { findings } = parseChange(chapter('- verdict: changes', '- why: x', '- change: A: x', '- move: A to b'));
    expect(findings.map(sentenceOf)).toEqual(['The key "move" is not known.']);
  });

  it('reads what only the form is wrong of, and says so', () => {
    const change = parseChange(chapter('* **Verdict:** changes.', '- why: x', 'goes on', '- change: `A.b`: x', '', 'More words.').replace('<!-- end', '<!-- End'));
    expect(change).toMatchObject({ verdict: 'changes', why: 'x goes on', changed: [{ target: 'A.b', text: 'x' }] });
    expect(change.findings.map(({ kind, weight, line }) => [kind, weight, line])).toEqual([['loose_form', 'noted', 2], ['loose_form', 'noted', 5], ['unread_text', 'noted', 7], ['loose_form', 'noted', 9]]);
  });

  it('reads names, channels, files and text with a semicolon', () => {
    const change = parseChange(chapter('- verdict: changes', '- why: x', '- new: A in src/a/; decides: one; two; not: three', '- new: B.c: four', '- new: note:lock: x', '- new: terminal.openAt: y', '- change: note:save: five', '- change: plugin in plugins/a/index.ts: six', '- decision: new: seven'));
    expect(change).toMatchObject({
      newComponents: [{ name: 'A', folder: 'src/a', decides: 'one; two', doesNotDecide: 'three' }],
      newMembers: [{ target: 'B.c', text: 'four' }, { target: 'note:lock' }, { target: 'terminal.openAt' }],
      changed: [{ target: 'note:save', text: 'five' }, { target: 'plugin', file: 'plugins/a/index.ts', text: 'six' }],
      decisions: [{ id: '', stance: 'new', text: 'seven' }],
      findings: [],
    });
  });

  it.each([
    ['no chapter', '# T', 'no_chapter'],
    ['a line that says something without a key', chapter('- verdict: changes', '- why: x', '- A goes'), 'unreadable'],
    ['a page text that was cut off', chapter('- verdict: changes', '- why: x', '<!-- page: a.md -->', '```markdown', '## A'), 'open_text'],
    ['a page text without a code block around it', chapter('- verdict: changes', '- why: x', '<!-- page: a.md -->', '### A', 'x'), 'no_text'],
    ['words beside the code blocks', pageText('<!-- page: a.md -->', '## A').replace('<!-- end', 'x\n<!-- end'), 'text_outside'],
    ['a fence that is not longer than one inside it', chapter('- verdict: changes', '- why: x', '<!-- page: a.md -->', '```markdown', '## A', '- ```', '  x', '```'), 'short_fence'],
    ['a code block that is not closed', chapter('- verdict: changes', '- why: x', '<!-- page: a.md -->', '````markdown', '## A', '```', 'x', '````'), 'open_fence'],
    ['two sections in one text', pageText('<!-- page: a.md -->', '## A\nx\n## B'), 'two_sections'],
    ['a page line it cannot read', pageText('<!-- Pages: a.md -->', '## A'), 'unreadable_page'],
    ['a text that is too long', `${chapter('- verdict: fits', '- why: x')}\n${'x '.repeat(250_000)}`, 'too_large'],
  ])('refuses %s', (_, text, kind) => {
    expect(kinds(text)).toContain(`refused ${kind}`);
  });

  it('takes no change that was cut off, wherever that was', () => {
    const text = `${chapter('- verdict: changes', '- why: x', '- change: A: x', '- gone: B', '', '<!-- page: a.md -->', '', '```markdown', '## A', '```', '', '<!-- page: b.md -->', '', '```markdown', '## B', '```', '')}`;
    for (const whole of [text, text.replaceAll('\n', '\r\n'), asChapter(text)]) {
      expect(parseChange(whole).findings).toEqual([]);
      const end = whole.indexOf('-->', whole.indexOf('<!-- end')) + 3;
      const taken = Array.from({ length: end }, (_, i) => whole.slice(0, i)).filter((cut) => !kinds(cut).some((kind) => kind.startsWith('refused')));
      expect(taken).toEqual([]);
    }
  });

  it('leaves what stands after the last line to the text around it, and says so', () => {
    const change = parseChange(`${chapter('- verdict: changes', '- why: x', '- change: A: x')}\n\n- gone: B\n`);
    expect(change).toMatchObject({ gone: [], findings: [{ kind: 'after_end', line: 8 }] });
    expect(kinds(`${pageText('<!-- page: a.md -->', '## A')}\n<!-- page: b.md; gone -->`)).toContain('refused stray_page');
  });

  it('names signs in a page text that cannot be seen, but not those of an emoji', () => {
    const { findings } = parseChange(pageText('<!-- page: a.md -->', '## A\n\nx\u200by \u{e0041}\u202e'));
    expect(findings.map(sentenceOf)).toEqual(['The text for "## A" holds signs that cannot be seen: U+200B in line 3 of the text, U+E0041 in line 3 of the text, U+202E in line 3 of the text']);
    expect(findings).toMatchObject([{ weight: 'noted', line: 9 }]);
    expect(kinds(pageText('<!-- page: a.md -->', '## A\n\n\u{1f469}\u{1f3fd}\u200d\u{1f4bb} \u2764\ufe0f\u200d\u{1f525}\tx'))).toEqual([]);
  });

  it('reads a page line in capitals, and says so', () => {
    expect(parseChange(pageText('<!-- Page: a.md; Was: ## B -->', '## A'))).toMatchObject({ pages: [{ page: 'a.md', heading: '## B', text: '## A' }], findings: [{ kind: 'loose_form' }] });
  });

  it.each(['../a.md', '/a.md', 'C:/a.md', 'a\\b.md', '.git/a.md', 'docs/.a.md', 'docs./a.md', 'docs/CON.md', 'docs/com1.x.md', 'nul/a.md', 'a\u202emd.md', 'a\u0000.md', 'a\u200b.md', '~/a.md'])('refuses the path %j', (path) => {
    expect(kinds(pageText(`<!-- page: ${path} -->`, '## A'))).toEqual(['refused unreadable_page']);
  });

  it('reads which file an end of a connection means, and leaves a line without one as it was', () => {
    const { edges, findings } = parseChange(chapter('- verdict: changes', '- why: x', '- edge: plugin in a/main/index.ts -> `Log` in a/shared/: add', '- edge: plugin -> Log: add'));
    expect(edges).toEqual([{ from: 'plugin', fromFile: 'a/main/index.ts', to: 'Log', toFile: 'a/shared', member: 'add', line: 4 }, { from: 'plugin', to: 'Log', member: 'add', line: 5 }]);
    expect(findings.filter(({ kind }) => kind === 'unreadable')).toEqual([]);
  });

  it('says of a line it cannot read what a line of its key looks like', () => {
    const { findings } = parseChange(chapter('- verdict: changes', '- why: x', '- edge: A uses B'));
    expect(findings.map(sentenceOf)).toEqual(['This line cannot be read: edge: A uses B. It has to look like this: - edge: Component -> Component: member, or - edge: Component in path -> Component in path: member']);
  });
});
