import { describe, expect, it } from 'vitest';
import type { SkillView } from '../../../shared/plugin-api/renderer';
import { skillsForQuery, skillsSlashSource } from './prompt-slash';
import type { SkillChip } from './skill-chips';

const view = (name: string, more: Partial<SkillView> = {}): SkillView => ({
  vaultId: 'v',
  path: `templates/prompts/${name.toLowerCase()}/SKILL.md`,
  kind: 'skill',
  name,
  line: `${name} line`,
  body: `Body of ${name}`,
  state: 'in-use',
  byItself: true,
  private: false,
  foreign: [],
  ...more,
});
const LIST = [view('Reports'), view('Minutes', { state: 'draft' }), view('Review', { kind: 'prompt', state: 'draft', line: '' }), view('Diary', { private: true })];

/** The skills in the composer's `/` menu (the menu itself: the base's `host/slash.spec.ts`). */
describe('the skills as a slash source', () => {
  const open = (skills: readonly SkillView[] = LIST) => {
    const picked: SkillChip[] = [];
    const source = skillsSlashSource('Skills', { load: () => Promise.resolve(skills), empty: 'No skills yet', draft: 'Draft', tooLong: 'Too long', responder: 'assistant', pick: (chip) => picked.push(chip) });
    return { picked, rows: async (query: string, responderId = 'assistant') => source.items(query, { responderId, conversation: { id: null } }) };
  };

  it('lists all for its own words, else those with the word, a name that begins with it first', () => {
    expect(skillsForQuery(LIST, 'Prompts')).toHaveLength(4);
    expect(skillsForQuery(LIST, 'skills')).toHaveLength(4);
    expect(skillsForQuery([view('Family', { path: 'x' }), ...LIST], 'mi').map(({ name }) => name)).toEqual(['Minutes', 'Family']);
    expect(skillsForQuery(LIST, 'reports l').map(({ name }) => name)).toEqual(['Reports']);
    expect(skillsForQuery(LIST, 'nothing')).toEqual([]);
    expect(skillsForQuery([view('Überblick'), ...LIST], 'uberbl').map(({ name }) => name)).toEqual(['Überblick']);
  });

  it('puts a skill on the message in the Assistant\'s chat, a draft as one, and fills the input with a prompt file', async () => {
    const { picked, rows } = open();
    const [reports, minutes, review] = await rows('');
    reports!.run!();
    minutes!.run!();
    expect(picked).toMatchObject([{ name: 'Reports' }, { name: 'Minutes', draft: true }]);
    expect(picked[0]!.draft).toBeUndefined();
    expect(minutes!.description).toBe('Draft');
    expect(review).toEqual({ label: 'Review', insert: 'Body of Review' });
  });

  it('names the plugin a skill comes from, and finds it by that', async () => {
    const { picked, rows } = open([...LIST, view('Tides', { from: 'Harbour', vaultId: 'agent-plugin:harbour' })]);
    const [tides, ...others] = await rows('harb');
    expect([tides!.label, tides!.description, others]).toEqual(['Tides', 'Harbour · Tides line', []]);
    tides!.run!();
    expect(picked).toMatchObject([{ name: 'Tides', vaultId: 'agent-plugin:harbour' }]);
  });

  it('fills the input of another conversation, and never with a skill of a private folder', async () => {
    const rows = await open().rows('', 'tickets.chat');
    expect(rows.map(({ label, insert }) => [label, insert])).toEqual([['Reports', 'Body of Reports'], ['Minutes', 'Body of Minutes'], ['Review', 'Body of Review']]);
  });

  it('inserts the text a prompt file has now, also when it changed while he typed', async () => {
    const list = [view('Review', { kind: 'prompt', body: 'Old text' })];
    const { rows } = open(list);
    await rows('');
    list[0] = view('Review', { kind: 'prompt', body: 'New text' });
    expect((await rows('re'))[0]!.insert).toBe('New text');
  });

  it('says of a draft that is too long that it is, and puts it on no message', async () => {
    expect(await open([view('Reports', { state: 'draft', tooLong: true })]).rows('')).toEqual([{ label: 'Reports', description: 'Too long' }]);
  });

  it('says that there are none, only where they are asked for', async () => {
    expect(await open([]).rows('ski')).toEqual([{ label: 'No skills yet' }]);
    expect(await open([]).rows('summ')).toEqual([]);
  });
});
