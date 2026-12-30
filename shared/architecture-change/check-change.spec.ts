import { describe, expect, it } from 'vitest';
import { checkChange, comparePage, parseChange, sentenceOf, weaveChange, type CheckedChange, type CodeFacts, type CodeReading, type ReadPage } from './index';

const FACTS: CodeFacts = {
  names: [
    { name: 'Saver', file: 'src/save/saver.ts', members: ['save'], users: ['src/app/editor.ts', 'src/main.ts'] },
    { name: 'Editor', file: 'src/app/editor.ts', members: ['open'], users: [] },
    { name: 'plugin', file: 'plugins/a/index.ts', members: [], users: [] },
    { name: 'plugin', file: 'plugins/b/index.ts', members: [], users: [] },
  ],
  decisions: [{ id: 'ADR-0060', path: 'docs/adr/0060-x.md', status: 'Accepted' }],
  leftOut: [],
};
const PAGE = '# Saving\n\n## Parts\n\n`Saver` writes.\n';

const ASKS = '- asks: behaviour; missing: "Something is new about the parts here."';

function check(rows: string, code: CodeReading = FACTS): CheckedChange {
  return checkChange(parseChange(`### Architecture change\n- verdict: changes\n- why: x\n${ASKS}\n${rows}\n\n<!-- end of pages -->\n`), code, () => PAGE, ['a.md']);
}
const said = (checked: CheckedChange): readonly string[] => checked.findings.map((finding) => `${finding.weight}: ${sentenceOf(finding)}`);

describe('checkChange', () => {
  it('agrees with what the code has', () => {
    const checked = check('- new: Queue in src/save\n- edge: Editor -> Queue: later\n- change: Saver.save: x\n- decision: ADR-0060 fits: x');
    expect(checked.findings).toEqual([]);
    expect([...checked.newComponents, ...checked.edges, ...checked.changed, ...checked.decisions].map(({ standing }) => standing)).toEqual(['agrees', 'agrees', 'agrees', 'agrees']);
    expect(checked.affected).toEqual([{ file: 'src/main.ts', names: [], uses: 'Saver' }]);
  });

  it('looks the sentences up that ask the owner, however the page writes them', () => {
    const page = '# Saving\n\nOnly the **active** vault\nis [watched](a.md) by `Saver`.\n\n- One of these words is here.\n\n<!-- Nobody reads this hidden sentence. -->\n\n```text\nThis one is only an example.\n```\n';
    const ask = (says: string, all: readonly string[] | null = ['a.md', 'b.md'], pageOf: ReadPage = (path) => (path === 'a.md' ? page : '# B\n')): readonly string[] => {
      const checked = checkChange(parseChange(`### Architecture change\n- verdict: changes\n- why: x\n- asks: behaviour; ${says}\n- change: Saver: x\n<!-- end of pages -->`), FACTS, pageOf, all);
      return [checked.asks?.[0]?.standing ?? '', ...checked.findings.filter(({ line }) => line === 4).map(({ kind }) => kind)];
    };
    for (const same of ['Only the active vault is watched by Saver.', 'Only the *active*   vault is watched by `Saver`.']) {
      expect(ask(`false: "${same}" in a.md`)).toEqual(['agrees']);
      expect(ask(`missing: "${same}"`)).toEqual(['contradicts', 'sentence_there']);
    }
    for (const other of ['Only the active vaults are watched.', 'ne of these word', 'Nobody reads this hidden sentence.', 'This one is only an example.', 'watched by Saver. One of these']) {
      expect(ask(`false: "${other}" in a.md`)).toEqual(['contradicts', 'sentence_not_there']);
    }
    expect(ask('false: "Only the active vault is watched by Saver." in b.md')).toEqual(['contradicts', 'sentence_not_there']);
    expect(ask('false: "Saver writes to disk." in a.md', null, () => null)).toEqual(['contradicts', 'no_page']);
    expect(ask('missing: "Every folder is watched by it."')).toEqual(['agrees']);
    // Nobody named the pages, or one could not be read: then it is not said that no page has the sentence.
    expect(ask('missing: "Every folder is watched by it."', null)).toEqual(['unchecked', 'sentence_not_looked_up']);
    expect(ask('missing: "Every folder is watched by it."', ['a.md'], () => ({ unread: 'too large' }))).toEqual(['unchecked', 'sentence_not_looked_up']);
  });

  it('takes only a whole sentence of the page, and one whose names are quoted without their signs', () => {
    const says = (page: string, quote: string): string | undefined => checkChange(parseChange(`### Architecture change\n- verdict: changes\n- why: x\n- asks: behaviour; false: "${quote}" in a.md\n- change: Saver: x\n<!-- end of pages -->`), FACTS, () => page, ['a.md']).asks?.[0]?.standing;
    expect(says('It is not true that the vault is watched.', 'the vault is watched.')).toBe('contradicts');
    expect(says('See e.g. the active vault here.', 'the active vault here.')).toBe('contradicts');
    const same = [['Only the <b>active</b>.', 'Only the active.'], ['It writes `<name>.md` files.', 'It writes <name>.md files.'], ['One. Then `__init__` is read. Two.', 'Then __init__ is read.'], ['- The vault is watched', 'The vault is watched.'], ['It says “no” to all.', 'It says "no" to all.']];
    expect(same.map(([page, quote]) => says(page!, quote!))).toEqual(same.map(() => 'agrees'));
  });

  it('says of a name it does not know only that it was not found', () => {
    const checked = check('- change: Hidden: x\n- change: Saver.flush: x\n- edge: Editor -> Nobody');
    expect(said(checked)).toEqual([
      'not_found: Hidden was not found among the exported names.',
      'not_found: flush was not found among the public members of Saver.',
      'not_found: Nobody was not found among the exported names.',
    ]);
    expect(checked.usersUnknown).toEqual(['Hidden']);
  });

  it('contradicts what is there already, is still used or was never decided', () => {
    const checked = check('- new: Editor in src/app\n- gone: Saver\n- edge: Editor -> Saver\n- decision: ADR-0099 fits: x');
    expect(checked.findings.map(({ kind }) => kind)).toEqual(['already_there', 'gone_in_use', 'goes_too', 'no_decision']);
    expect(check('- edge: Editor -> Saver').findings.map(({ kind }) => kind)).toEqual(['edge_exists']);
    expect(said(check('- gone: Saver'))).toEqual([
      'contradicts: Saver goes, but these files use it, and no line says what becomes of them: src/app/editor.ts. A line such as "- change: <Name> in <file>: ..." settles each',
    ]);
    expect(check('- gone: Saver\n- change: Editor in src/app/editor.ts: x').findings).toEqual([]);
    expect(check('- change: Saver.save: x\n- gone: Saver\n- change: Editor: x').changed[0]?.standing).toBe('contradicts');
  });

  it('contradicts a member that goes while somebody the plan does not name calls it', () => {
    const [saver, ...others] = FACTS.names;
    const facts = { ...FACTS, names: [{ ...saver!, memberUsers: { save: ['src/app/editor.ts', 'src/main.ts'] } }, ...others] };
    expect(said(check('- gone: Saver.save', facts))[0]).toContain('contradicts: Saver.save goes, but these files use it, and no line says what becomes of them: src/app/editor.ts.');
    expect(check('- gone: Saver.save\n- change: Editor: x', facts).findings).toEqual([]);
  });

  it('does not take a member of another component for one of the named one in a page text', () => {
    const text = (words: string, facts = FACTS): readonly string[] => check(`- change: Saver.save: x\n\n<!-- page: a.md; was: ## Parts -->\n\n\`\`\`\`markdown\n## Parts\n\n${words}\n\`\`\`\``, facts).findings.map(({ kind, names }) => `${kind} ${names.name}`);
    expect(text('`Saver.open()` and `Saver.save`, in `Saver.ts`.')).toEqual(['text_names_unknown Saver.open']);
    expect(text('`Saver.open()`', { ...FACTS, names: FACTS.names.map((one) => ({ ...one, isOpen: true as const })) })).toEqual([]);
  });

  it('takes a component that goes and comes for a moved one', () => {
    expect(check('- gone: Saver\n- new: Saver in src/app').findings).toEqual([]);
  });

  it('asks which file is meant when several export the name', () => {
    expect(check('- change: plugin: x').findings.map(({ kind }) => kind)).toEqual(['name_twice']);
    expect(check('- change: plugin in plugins/a/index.ts: x').findings).toEqual([]);
  });

  it('says which end of a connection can mean several files, and what would tell them apart', () => {
    const ends = (row: string): readonly string[] => said(check(row));
    const [a, b] = ['plugins/a/index.ts', 'plugins/b/index.ts'];
    expect(ends('- edge: plugin -> Saver: save')).toEqual([`noted: plugin is exported by several files, and this line does not say which it means: ${a}, ${b}. This says it: - edge: plugin in ${a} -> Saver: save`]);
    expect(ends('- edge: plugin -> plugin')[0]).toContain(`This says it: - edge: plugin in ${a} -> plugin in ${b}`);
    expect(ends(`- edge: plugin in ${b} -> Saver: save`)).toEqual([]);
    expect(ends(`- edge: plugin -> Saver: save\n- change: plugin in ${b}: saves`)).toEqual([]);
    expect(ends('- edge: plugin in plugins/c -> Saver: save')).toEqual(['not_found: plugin in plugins/c was not found among the exported names.']);
  });

  it('does not look for a member the plan can bring with what it says of the component', () => {
    const facts = { ...FACTS, names: [...FACTS.names, { name: 'pick', file: 'src/save/pick.ts', members: [], users: [], isOpen: true as const, isFunction: true as const }, { name: 'recall', file: 'src/save/saver.ts', members: [], users: [] }] };
    const kinds = (row: string): readonly string[] => check(row, facts).findings.map(({ kind }) => kind);
    expect(kinds('- edge: Editor -> pick: shown')).toEqual(['member_open']);
    expect([...kinds('- edge: Editor -> pick: pick'), ...kinds('- edge: plugin in plugins/a -> Saver: recall')]).toEqual([]);
    expect(kinds('- edge: plugin in plugins/a -> Saver: wipe')).toEqual(['no_member']);
    expect(kinds('- edge: plugin in plugins/a -> Saver: wipe\n- change: Saver: can wipe')).toEqual(['member_open']);
  });

  it('calls nothing right that was not looked up', () => {
    const checked = check('- change: Saver: x\n- new: Queue in src/save\n- change: note:save: x', { unread: 'too big' });
    expect([...checked.changed, ...checked.newComponents].map(({ standing }) => standing)).toEqual(['unchecked', 'unchecked', 'unchecked']);
    expect(checked).toMatchObject({ codeUnread: 'too big', usersUnknown: ['Saver', 'note:save'] });
    expect(check('- change: note:save: x').changed[0]?.standing).toBe('unchecked');
  });

  it('says that a member is private, where it would else not be found', () => {
    const facts = { ...FACTS, names: [{ name: 'Saver', file: 'src/save/saver.ts', members: ['save'], hidden: ['lock'], users: [] }] };
    const checked = check('- change: Saver.lock: x', facts);
    expect(said(checked)).toEqual(['noted: lock is private in Saver: no other component can call it.']);
    expect(checked.changed[0]?.standing).toBe('agrees');
    const uses = check('- new: Queue in src/save\n- edge: Queue -> Saver: lock', facts);
    expect([said(uses), uses.edges[0]?.standing]).toEqual([['contradicts: lock is private in Saver, and no line says that this changes.'], 'contradicts']);
  });

  it.each<[string, string, Partial<CodeFacts>, string, string]>([
    ['a member of a component its file uses already', '- edge: Editor -> Saver: save', {}, 'edge_known', 'unchecked'],
    ['a decision that was replaced', '- decision: ADR-0060 fits: x\n- change: Editor: x', { decisions: [{ id: 'ADR-0060', path: 'x.md', status: 'Superseded by ADR-0070' }] }, 'decision_ended', 'contradicts'],
    ['a decision that is not decided', '- decision: ADR-0060 fits: x\n- change: Editor: x', { decisions: [{ id: 'ADR-0060', path: 'x.md', status: 'Proposed' }] }, 'decision_not_accepted', 'unchecked'],
    ['a new name while something was not read', '- new: Foo in src/save', { leftOut: ['src/huge.ts'] }, 'not_all_read', 'unchecked'],
    ['a new channel', '- new: note:lock: x', {}, 'not_checked', 'unchecked'],
    ['a new command', '- new: terminal.typeCommand: x', {}, 'not_checked', 'unchecked'],
    ['a name that is there in the same folder', '- new: plugin in plugins/a', {}, 'already_there', 'contradicts'],
  ])('does not agree with %s', (_, row, facts, kind, standing) => {
    const checked = check(row, { ...FACTS, ...facts });
    expect(checked.findings.map((finding) => finding.kind)).toEqual([kind]);
    expect([...checked.edges, ...checked.decisions, ...checked.newComponents, ...checked.newMembers].map((one) => one.standing)).toEqual([standing]);
  });

  it('notes a second component of one name, and agrees', () => {
    const checked = check('- new: plugin in src/app');
    expect(checked.findings.map(({ kind, weight }) => [kind, weight])).toEqual([['name_elsewhere', 'noted']]);
    expect(checked.newComponents[0]?.standing).toBe('agrees');
  });

  it('finds everything weaving stops at', () => {
    const text = (path: string, name: string): string => `<!-- page: ${path} -->\n\n\`\`\`markdown\n${name}\n\nx\n\`\`\`\n`;
    for (const pages of [text('docs/a.md', '# Saving') + text('docs/A.md', '## Parts'), text('a.md', '## Other') + text('b.md', '## Parts'), text('a.md', '## Parts\n\n[x]: y') + text('a.md', '## Parts')]) {
      const change = parseChange(`### Architecture change\n- verdict: changes\n- why: x\n${ASKS}\n${pages}\n<!-- end of pages -->`);
      const woven = weaveChange(change, () => PAGE, () => PAGE);
      expect(woven.woven ? [] : woven.findings).not.toEqual([]);
      expect(checkChange(change, FACTS, () => PAGE).findings).toEqual(expect.arrayContaining([...(woven.woven ? [] : woven.findings)]));
    }
  });

  it('compares the pages with their new texts, and names one it could not compare', () => {
    const pages = (heading: string): string => `\n<!-- page: a.md -->\n\n\`\`\`markdown\n${heading}\n\n\`Saver\` writes, \`QueueOfSaves\` waits.\n\`\`\``;
    const checked = check(pages('## Parts'));
    expect(checked.pages.map(({ title, blocks }) => [title, blocks.map(({ fate }) => fate)])).toEqual([['Saving', ['same', 'same', 'same']]]);
    expect(said(checked)).toEqual(['noted: These names of the new text were not found in the code, and the page does not have them today: QueueOfSaves']);
    expect(check(pages('## Other'))).toMatchObject({ pages: [], pagesNotCompared: ['a.md'], findings: [{}, { kind: 'no_section' }] });
  });
});

describe('comparePage', () => {
  it('shows changed words and rows, and says when a difference is not to be seen', () => {
    const table = (row: string): string => `| a | b |\n|---|---|\n| x | ${row} |\n`;
    const { blocks } = comparePage('a.md', `One two three four.\n\n${table('old')}`, `One two six four.\n\n${table('new')}`);
    expect(blocks.flatMap(({ cells }) => cells.flat()).filter(({ fate }) => fate !== 'same').map(({ text, fate }) => `${fate} ${text}`)).toEqual(['gone three', 'new six', 'gone old', 'new new']);
    expect(comparePage('a.md', 'a b\n', 'a\n\n\n'.replace('a\n', 'a\nb\n'))).toMatchObject({ unseen: true });
    expect(comparePage('a.md', '- a\r\n', '- a\n')).toMatchObject({ unseen: false });
  });

  const SAVED = '`Saver` writes the note after two seconds.';
  const LONG = 'What another program wrote in between is never overwritten: the owner sees both texts and decides.';
  it.each([
    ['one sentence changed, one gone and one added', `${SAVED} It keeps a copy. Nothing leaves the computer.`, `${SAVED.replace('two', 'five')} Nothing leaves the computer. ${LONG}`,
      `Saver writes the note after [-two-]{+five+} seconds. [-It keeps a copy. -]Nothing leaves the computer.{+ ${LONG}+}`],
    ['a short paragraph that got a long sentence', SAVED, `${SAVED} ${LONG}`, `Saver writes the note after two seconds.{+ ${LONG}+}`],
    ['a sentence with an insertion before others that are new', 'A window that waits is closed.', `A window that waits or grows is closed. ${LONG}`, `A window that waits {+or grows +}is closed.{+ ${LONG}+}`],
    ['a rewritten sentence as a whole', 'The note is saved by the editor. It waits.', 'Who types the text writes the file of the note at once. It waits.', '[-The note is saved by the editor. -]{+Who types the text writes the file of the note at once. +}It waits.'],
    ['a sentence that became two', 'The editor writes, and the service keeps the old text.', 'The editor writes. The service keeps the old text.', 'The editor writes[-, and the-]{+. The+} service keeps the old text.'],
    ['a point that ends no sentence', 'It ends e.g. Drey at once.', 'It ends e.g. Drey later.', 'It ends e.g. Drey [-at once-]{+later+}.'],
  ])('marks in a paragraph, an item and a cell only what changes: %s', (_, before, after, marked) => {
    const signs = { same: ['', ''], gone: ['[-', '-]'], new: ['{+', '+}'] } as const;
    for (const page of [(text: string) => text, (text: string) => `- ${text}`, (text: string) => `| a | b |\n|---|---|\n| x | ${text} |`]) {
      const block = comparePage('a.md', page(before), page(after)).blocks.at(-1)!;
      expect(block.cells.at(-1)!.map(({ text, fate }) => `${signs[fate][0]}${text}${signs[fate][1]}`).join('')).toBe(marked);
    }
  });

  it('takes the block that has the most in common for the one that changed', () => {
    const row = (name: string, text: string): string => `| ${name} | ${text} |\n`;
    const page = (...rows: readonly string[]): string => `| a | b |\n|---|---|\n${rows.join('')}`;
    const { blocks } = comparePage('a.md', page(row('One', 'keeps the text of the note'), row('Two', 'keeps the text of the tab')), page(row('Two', 'keeps the text of the note')));
    expect(blocks.map(({ fate, cells }) => [fate, cells[0]![0]!.text])).toEqual([['same', 'a'], ['gone', 'One'], ['same', 'Two']]);
  });

  it.each([
    ['a comment as a link definition', '[//]: # (secret)'],
    ['the title of a link', 'word [x](y.md "secret")'],
    ['words after the language of a code block', '```ts secret\nx\n```'],
    ['a link without words', 'word [](http://secret)'],
    ['a cell too many', '| a |\n|---|\n| b | secret |'],
    ['a name in a comment that is no block of its own', '- \n[secret]: x'],
  ])('shows %s', (_, text) => {
    const shown = comparePage('a.md', '# T\n', `# T\n\n${text}\n`).blocks.filter(({ fate }) => fate === 'new').map(({ source, cells }) => source + JSON.stringify(cells));
    expect(shown.join('\n')).toContain('secret');
  });

  it('shows the frontmatter of a new page, and of an old one only when it changes', () => {
    const page = '---\nowner: x\n---\n# T\n';
    expect(comparePage('a.md', null, page).blocks.map(({ kind, source, fate }) => [kind, source, fate])).toEqual([['code', '---\nowner: x\n---\n', 'new'], ['heading', '', 'new']]);
    expect(comparePage('a.md', page, `${page}\nmore\n`).blocks.map(({ kind }) => kind)).toEqual(['heading', 'paragraph']);
    expect(comparePage('a.md', page, page.replace('x', 'y')).blocks.map(({ fate }) => fate)).toEqual(['gone', 'new', 'same']);
  });

  it('shows two very long texts as gone and new instead of comparing them word by word', () => {
    const words = (sign: string): string => Array.from({ length: 20_000 }, (_, i) => `${sign}${i}`).join(' ');
    expect(comparePage('a.md', words('a'), words('b')).blocks.map(({ fate }) => fate)).toEqual(['gone', 'new']);
  });

  it.each([
    ['words that are struck out', 'never write', '~~never~~ write'],
    ['the number of an item', '1. a', '4. a'],
    ['the sign of an item', '- a', '* a'],
    ['a code block that becomes live HTML', '```\n<img src=x>\n```', '<img src=x>'],
    ['indented code that becomes live HTML', '    <img src=x>', '<img src=x>'],
    ['a code block whose comment vanishes', '```\n<!-- rule -->\n```', '<!-- rule -->'],
    ['a ruler', 'x\n\n***\n\ny', 'x\n\ny'],
    ['how a table is aligned', '| a |\n|---|\n| 1 |', '| a |\n|--:|\n| 1 |'],
    ['a fixed line break', 'a\nb', 'a  \nb'],
    ['a picture that becomes a link', '![a](x.png)', '[a](x.png)'],
    ['a sign that is not taken as one any more', 'a \\<b>', 'a <b>'],
  ])('shows %s, also beside another change', (_, before, after) => {
    const page = (text: string, other: string): string => `# T\n\n${text}\n\n## B\n\n${other}\n`;
    const { blocks } = comparePage('a.md', page(before, 'old'), page(after, 'new'));
    const codeOf = (fate: string): string => blocks.filter((block) => block.kind === 'code' && block.fate === fate).map(({ source }) => source).join('');
    for (const [fate, text, other] of [['gone', before, after], ['new', after, before]] as const) {
      const own = text.split('\n').filter((line) => line !== '' && !other.split('\n').includes(line));
      own.forEach((line) => expect(codeOf(fate)).toContain(line));
    }
  });

  it('shows a sign that changes together with words of the same block', () => {
    const { blocks } = comparePage('a.md', '1. You never write to the old folder.\n', '3. You ~~never~~ write to the new folder.\n');
    expect(blocks.filter(({ kind }) => kind === 'code').map(({ fate, source }) => [fate, source])).toEqual([['gone', '1. You never write to the old folder.\n'], ['new', '3. You ~~never~~ write to the new folder.\n']]);
  });
});
