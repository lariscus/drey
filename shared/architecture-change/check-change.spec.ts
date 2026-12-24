import { describe, expect, it } from 'vitest';
import { checkChange, comparePage, parseChange, sentenceOf, type CheckedChange, type CodeFacts, type CodeReading } from './index';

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

function check(rows: string, code: CodeReading = FACTS): CheckedChange {
  return checkChange(parseChange(`### Architecture change\n- verdict: changes\n- why: x\n${rows}\n`), code, () => PAGE);
}
const said = (checked: CheckedChange): readonly string[] => checked.findings.map((finding) => `${finding.weight}: ${sentenceOf(finding)}`);

describe('checkChange', () => {
  it('agrees with what the code has', () => {
    const checked = check('- new: Queue in src/save\n- edge: Editor -> Queue: later\n- change: Saver.save: x\n- decision: ADR-0060 fits: x');
    expect(checked.findings).toEqual([]);
    expect([...checked.newComponents, ...checked.edges, ...checked.changed, ...checked.decisions].map(({ standing }) => standing)).toEqual(['agrees', 'agrees', 'agrees', 'agrees']);
    expect(checked.affected).toEqual([{ file: 'src/main.ts', names: [], uses: 'Saver' }]);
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
    expect(checked.findings.map(({ kind }) => kind)).toEqual(['already_there', 'edge_exists', 'no_decision']);
    expect(check('- gone: Saver').findings.map(({ kind }) => kind)).toEqual(['gone_in_use']);
  });

  it('takes a component that goes and comes for a moved one', () => {
    expect(check('- gone: Saver\n- new: Saver in src/app').findings).toEqual([]);
  });

  it('asks which file is meant when several export the name', () => {
    expect(check('- change: plugin: x').findings.map(({ kind }) => kind)).toEqual(['name_twice']);
    expect(check('- change: plugin in plugins/a/index.ts: x').findings).toEqual([]);
  });

  it('calls nothing right that was not looked up', () => {
    const checked = check('- change: Saver: x\n- new: Queue in src/save\n- change: note:save: x', { unread: 'too big' });
    expect([...checked.changed, ...checked.newComponents].map(({ standing }) => standing)).toEqual(['unchecked', 'unchecked', 'unchecked']);
    expect(checked).toMatchObject({ codeUnread: 'too big', usersUnknown: ['Saver', 'note:save'] });
    expect(check('- change: note:save: x').changed[0]?.standing).toBe('unchecked');
  });

  it('compares the pages with their new texts, and names one it could not compare', () => {
    const pages = (heading: string): string => `\n<!-- page: a.md -->\n${heading}\n\n\`Saver\` writes, \`QueueOfSaves\` waits.\n\n<!-- end of pages -->`;
    const checked = check(pages('## Parts'));
    expect(checked.pages.map(({ title, blocks }) => [title, blocks.map(({ fate }) => fate)])).toEqual([['Saving', ['same', 'same', 'same']]]);
    expect(said(checked)).toEqual(['noted: These names of the new text were not found among the exported names, and the page does not have them today: QueueOfSaves']);
    expect(check(pages('## Other'))).toMatchObject({ pages: [], pagesNotCompared: ['a.md'], findings: [{}, { kind: 'no_section' }] });
  });
});

describe('comparePage', () => {
  it('shows changed words and rows, and says when a difference is not to be seen', () => {
    const table = (row: string): string => `| a | b |\n|---|---|\n| x | ${row} |\n`;
    const { blocks } = comparePage('a.md', `One two three four.\n\n${table('old')}`, `One two six four.\n\n${table('new')}`);
    expect(blocks.flatMap(({ cells }) => cells.flat()).filter(({ fate }) => fate !== 'same').map(({ text, fate }) => `${fate} ${text}`)).toEqual(['gone three', 'new six', 'gone old', 'new new']);
    expect(comparePage('a.md', '- a\n', '* a\n')).toMatchObject({ unseen: true });
    expect(comparePage('a.md', '- a\r\n', '- a\n')).toMatchObject({ unseen: false });
  });
});
