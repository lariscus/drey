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
    const loads = { count: 0 };
    const source = skillsSlashSource('Skills', { load: () => (loads.count++, Promise.resolve(skills)), empty: 'No skills yet', draft: 'Draft', responder: 'assistant', pick: (chip) => picked.push(chip) });
    return { picked, loads, rows: async (query: string, responderId = 'assistant') => source.items(query, { responderId, conversation: { id: null } }) };
  };

  it('lists all for a prefix of its own words, else those with the word in name, line or path', () => {
    expect(skillsForQuery(LIST, 'Prompt')).toHaveLength(4);
    expect(skillsForQuery(LIST, 'skill')).toHaveLength(4);
    expect(skillsForQuery(LIST, 'reports l').map(({ name }) => name)).toEqual(['Reports']);
    expect(skillsForQuery(LIST, 'nothing')).toEqual([]);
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

  it('fills the input of another conversation, and never with a skill of a private folder', async () => {
    const rows = await open().rows('', 'tickets.chat');
    expect(rows.map(({ label, insert }) => [label, insert])).toEqual([['Reports', 'Body of Reports'], ['Minutes', 'Body of Minutes'], ['Review', 'Body of Review']]);
  });

  it('reads once while he types on, and again when the menu opens anew', async () => {
    const { rows, loads } = open();
    await rows('');
    await rows('re');
    expect(loads.count).toBe(1);
    await rows('');
    expect(loads.count).toBe(2);
  });

  it('says that there are none, only where they are asked for', async () => {
    expect(await open([]).rows('ski')).toEqual([{ label: 'No skills yet' }]);
    expect(await open([]).rows('summ')).toEqual([]);
  });
});
