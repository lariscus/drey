import { describe, expect, it } from 'vitest';
import { LINES_MAX, TEXT_MAX } from '../../shared/skills';
import { NoteLocks } from '../../packages/workspace/src/note-history/note-locks';
import { DIR, REPORTS, skillsOver, skillText } from './skills.spec-support';

const FIRST = skillText('Reports', 'Status reports');
const SECOND = skillText('Reports', 'Status reports and decisions', 'Two pages.');
const AT = { vaultId: 'work', path: REPORTS };
const KEY = `work:${REPORTS}`;
const anyone = { mayReadPrivate: false };

describe('a skill in use is the copy the owner put into use', () => {
  it('gives a model nothing of a draft, and after the press that very text, whoever changes the file', async () => {
    const { shelf, reader, disk } = skillsOver({ [KEY]: FIRST });
    expect(await reader.offered(anyone)).toEqual([]);
    expect(await reader.read('Reports', anyone)).toBeNull();
    expect(await shelf.list()).toMatchObject([{ name: 'Reports', state: 'draft' }]);

    expect(await shelf.press(AT, { text: FIRST, files: [] })).toEqual({ kind: 'done' });
    disk.set(KEY, SECOND);

    expect(await reader.offered(anyone)).toEqual(['- Reports: Status reports']);
    expect((await reader.read('reports', anyone))?.text).toContain('One page.');
    expect(await shelf.list()).toMatchObject([{ state: 'changed', line: 'Status reports' }]);
    expect((await shelf.inTab(AT))?.version?.text).toBe(FIRST);
  });

  it('refuses the press when the file does not say what he looked at, and ignores line ends', async () => {
    const { shelf, reader, disk } = skillsOver({ [KEY]: SECOND });
    expect(await shelf.press(AT, { text: FIRST, files: [] })).toEqual({ kind: 'changed' });
    expect(await reader.offered(anyone)).toEqual([]);
    disk.set(KEY, FIRST.replace(/\n/g, '\r\n'));
    expect(await shelf.press(AT, { text: FIRST, files: [] })).toEqual({ kind: 'done' });
    expect(await shelf.list()).toMatchObject([{ state: 'in-use' }]);
    expect(await shelf.press({ vaultId: 'work', path: 'notes/other.md' }, { text: '', files: [] })).toEqual({ kind: 'gone' });
  });

  it('is out of use when the file is deleted, and only the same text brings it back', async () => {
    const { shelf, reader, disk } = skillsOver({ [KEY]: FIRST });
    await shelf.press(AT, { text: FIRST, files: [] });
    disk.delete(KEY);
    expect(await reader.offered(anyone)).toEqual([]);
    disk.set(KEY, FIRST);
    expect(await reader.offered(anyone)).toHaveLength(1);
    disk.delete(KEY);
    expect(await shelf.list()).toEqual([]);
    disk.set(KEY, SECOND);
    expect(await shelf.list()).toMatchObject([{ state: 'draft' }]);
    disk.set(KEY, FIRST);
    expect(await reader.offered(anyone)).toEqual([]);
  });

  it('is out of use while its folder cannot be reached, and in use again after', async () => {
    const { shelf, reader, away, again } = skillsOver({ [KEY]: FIRST });
    await shelf.press(AT, { text: FIRST, files: [] });
    away.add('work');
    expect(await reader.offered(anyone)).toEqual([]);
    expect(await reader.pick(AT, anyone)).toBeNull();
    away.clear();
    expect(await again().reader.offered(anyone)).toHaveLength(1);
  });

  it('follows a rename in Drey, also to another case, and goes with a deletion there', async () => {
    const { shelf, reader, disk } = skillsOver({ [KEY]: FIRST });
    await shelf.press(AT, { text: FIRST, files: [] });
    for (const folder of [`${DIR}/Reports`, `${DIR}/status`]) {
      const from = [...disk.keys()][0]!.slice('work:'.length).replace('/SKILL.md', '');
      disk.clear();
      disk.set(`work:${folder}/SKILL.md`, FIRST);
      await shelf.rename({ vaultId: 'work', path: from }, { vaultId: 'work', path: folder });
      expect(await reader.offered(anyone)).toHaveLength(1);
    }
    await shelf.forget({ vaultId: 'work', path: `${DIR}/status` });
    expect(await shelf.list()).toMatchObject([{ state: 'draft' }]);
  });
});

describe('the files beside a skill', () => {
  const TABLE = `${DIR}/reports/table.md`;

  it('go into use with its text when they are what he looked at; a later change of one is a change of the skill', async () => {
    const { shelf, disk } = skillsOver({ [KEY]: FIRST });
    disk.set(`work:${TABLE}`, 'A | B');
    expect(await shelf.press(AT, { text: FIRST, files: [] })).toEqual({ kind: 'changed' });
    const { files } = (await shelf.inTab(AT))!;
    expect(files).toEqual([{ path: 'table.md', text: 'A | B' }]);
    expect(await shelf.press(AT, { text: FIRST, files })).toEqual({ kind: 'done' });
    expect(await shelf.list()).toMatchObject([{ state: 'in-use' }]);
    disk.set(`work:${TABLE}`, 'A | B | C');
    expect(await shelf.list()).toMatchObject([{ state: 'changed' }]);
    expect((await shelf.inTab(AT))?.version?.files).toEqual(files);
  });

  it('one that nobody may read is not taken, and named with the reason', async () => {
    const { shelf, disk } = skillsOver({ [KEY]: FIRST }, { deny: ['**/table.md'] });
    disk.set(`work:${TABLE}`, 'x');
    expect(await shelf.inTab(AT)).toMatchObject({ files: [], left: [{ path: 'table.md', why: 'closed' }] });
  });
});

describe('who may have a skill', () => {
  it('Private: its name, line and text only for a reader with the flag; Deny and Never read: for nobody', async () => {
    const at = (name: string) => ({ vaultId: 'work', path: `${DIR}/${name}/SKILL.md` });
    const names = ['family', 'closed', 'never', 'open'];
    const { shelf, reader } = skillsOver(Object.fromEntries(names.map((name) => [`work:${at(name).path}`, skillText(name, 'x')])), {
      pia: { default: 'open', folders: { [`main/${DIR}/family`]: 'local', [`main/${DIR}/closed`]: 'none' } },
      deny: [`${DIR}/never/`],
    });
    for (const name of names) {
      await shelf.press(at(name), { text: skillText(name, 'x'), files: [] });
    }
    expect(await reader.offered(anyone)).toEqual(['- open: x']);
    expect(await reader.offered({ mayReadPrivate: true })).toEqual(['- family: x', '- open: x']);
    expect(await reader.pick(at('family'), anyone)).toBeNull();
    expect(await reader.pick(at('family'), { mayReadPrivate: true })).toMatchObject({ private: true });
    expect(await reader.pick({ ...at('closed') }, { mayReadPrivate: true, draft: true })).toBeNull();
    expect((await shelf.list()).map(({ name, left }) => [name, left])).toEqual([['closed', 'closed'], ['family', 'private'], ['never', 'closed'], ['open', undefined]]);
  });

  it('says what others had a hand in until the press, and a marked folder for good; the version in use keeps its sources', async () => {
    const { shelf, reader } = skillsOver({ [KEY]: FIRST, [`notes:${REPORTS}`]: skillText('Mail', 'x') }, { foreign: ['Notes'] });
    await shelf.noteForeign(AT, ['example.org']);
    expect((await shelf.inTab(AT))?.foreign).toEqual(['example.org']);
    expect((await reader.pick(AT, { mayReadPrivate: false, draft: true }))?.foreign).toEqual(['example.org']);
    await shelf.press(AT, { text: FIRST, files: [] });
    expect((await shelf.inTab(AT))?.foreign).toEqual([]);
    expect((await shelf.inTab({ vaultId: 'notes', path: REPORTS }))?.foreign).toEqual(['Notes']);
    expect((await reader.read('Reports', anyone))?.foreign).toEqual(['example.org']);
    await shelf.noteForeign(AT, ['example.com']);
    expect((await reader.read('Reports', anyone))?.foreign).toEqual(['example.org']);
    expect((await reader.pick(AT, { mayReadPrivate: false, draft: true }))?.foreign).toEqual(['example.org', 'example.com']);
  });
});

describe('two Dreys on one folder', () => {
  it('that press at the same moment lose neither version', async () => {
    const paths = ['a', 'b', 'c', 'd'].map((name) => `${DIR}/${name}/SKILL.md`);
    const { root, again } = skillsOver(Object.fromEntries(paths.map((path) => [`work:${path}`, FIRST])));
    const dreys = [1, 2].map(() => again(new NoteLocks(`${root}/.locks`)));
    await Promise.all(paths.map((path, i) => dreys[i % 2]!.shelf.press({ vaultId: 'work', path }, { text: FIRST, files: [] })));
    for (const { shelf } of dreys) {
      expect((await shelf.list()).map(({ state }) => state)).toEqual(['in-use', 'in-use', 'in-use', 'in-use']);
    }
  });
});

describe('what a model gets of a skill', () => {
  it('is never a part of it: a text too long to be read whole is not put into use, tried or picked, and the list says so', async () => {
    const long = skillText('Reports', 'x', 'y'.repeat(TEXT_MAX));
    const { shelf, reader } = skillsOver({ [KEY]: long });
    expect(await shelf.press(AT, { text: long, files: [] })).toEqual({ kind: 'too-long' });
    expect(await reader.pick(AT, { mayReadPrivate: false, draft: true })).toBeNull();
    expect(await reader.has(AT, anyone)).toBe(true);
    expect(await shelf.list()).toMatchObject([{ state: 'draft', tooLong: true }]);
  });

  it('is read by the name as the list has it, also with a colon in it, and holds no sign he could not see', async () => {
    const text = skillText('Report: weekly', 'x', 'One\u200b page.\u{e0041} \u{1f468}\u200d\u{1f469}');
    const { shelf, reader } = skillsOver({ [KEY]: text });
    await shelf.press(AT, { text: text, files: [] });
    const name = (await reader.offered(anyone))[0]!.slice(2).split(':')[0]!;
    expect((await reader.read(name, anyone))?.text).toContain('One page. \u{1f468}\u200d\u{1f469}');
  });
});

describe('which skills go along with a message', () => {
  it('only one of a name, that of the open workspace; a draft there hides none of the notes folder', async () => {
    const { shelf, reader } = skillsOver({ [KEY]: FIRST, [`notes:${REPORTS}`]: SECOND });
    await shelf.press({ vaultId: 'notes', path: REPORTS }, { text: SECOND, files: [] });
    expect((await reader.read('Reports', anyone))?.vaultId).toBe('notes');
    await shelf.press(AT, { text: FIRST, files: [] });
    expect((await reader.read('Reports', anyone))?.vaultId).toBe('work');
    expect((await shelf.list()).map(({ vaultId, left }) => [vaultId, left])).toEqual([['work', undefined], ['notes', 'same-name']]);
  });

  it('stays within the budget, gives the name alone of those behind it, which can be read, and tells the list; By itself off leaves it to his own call', async () => {
    const files = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`${DIR}/s${10 + i}/SKILL.md`, skillText(`S${10 + i}`, 'y'.repeat(400))]));
    const { shelf, reader } = skillsOver(Object.fromEntries(Object.entries(files).map(([at, text]) => [`work:${at}`, text])));
    for (const [path, text] of Object.entries(files)) {
      await shelf.press({ vaultId: 'work', path }, { text: text, files: [] });
    }
    const offered = await reader.offered(anyone);
    const lines = offered.slice(0, -1);
    expect(lines.every((line) => line.length === 200)).toBe(true);
    expect(lines.join('\n').length).toBeLessThanOrEqual(LINES_MAX);
    const behind = (await shelf.list()).filter(({ left }) => left === 'no-room').map(({ name }) => name);
    expect(behind).toHaveLength(14 - lines.length);
    expect(offered.at(-1)).toBe(`More of them, by name only: ${behind.join('; ')}`);
    expect((await reader.read(behind[0]!, anyone))?.name).toBe(behind[0]);

    const at = { vaultId: 'work', path: `${DIR}/s10/SKILL.md` };
    await shelf.setByItself(at, false);
    expect(await reader.read('S10', anyone)).toBeNull();
    expect((await reader.pick(at, anyone))?.name).toBe('S10');
  });

  it('a prompt file is one too, and what lies beside a SKILL.md is not', async () => {
    const { shelf } = skillsOver({ [`work:${DIR}/review.md`]: '# Review\n> Checks a text\n\nRead it.', [KEY]: FIRST, [`work:${DIR}/reports/example.md`]: 'x' });
    expect((await shelf.list()).map(({ name, line, kind }) => [name, line, kind])).toEqual([['Reports', 'Status reports', 'skill'], ['Review', 'Checks a text', 'prompt']]);
  });

  it('the list has those in use first, then the drafts and the prompt files, from both folders together', async () => {
    const { shelf } = skillsOver({ [`work:${DIR}/a.md`]: '# A prompt', [KEY]: FIRST, [`notes:${DIR}/minutes/SKILL.md`]: skillText('Minutes', 'x') });
    await shelf.press({ vaultId: 'notes', path: `${DIR}/minutes/SKILL.md` }, { text: skillText('Minutes', 'x'), files: [] });
    expect((await shelf.list()).map(({ name }) => name)).toEqual(['Minutes', 'Reports', 'A prompt']);
  });
});
