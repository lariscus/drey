import type { SkillView, SlashItem, SlashSource } from '../../../shared/plugin-api/renderer';
import { foldText } from '../../../shared/section-search/fold.js';
import type { SkillChip } from './skill-chips.js';

/**
 * The owner's skills in the composer's `/` menu (req-537, ADR-0181; the menu is the base's,
 * `api.conversations.registerSlashSource`, req-881). In the Assistant's own chat a skill becomes a chip on the message,
 * and its text goes along when it is sent; in another conversation it fills the input. A prompt file always fills the
 * input. Nothing is sent by a pick.
 */
export interface SkillsLoad {
  load(): Promise<readonly SkillView[]>;
  /** The empty state's row, e.g. "No skills yet". */
  readonly empty: string;
  /** The detail of a skill that is not in use yet. */
  readonly draft: string;
  /** The detail of a draft with more text than a model can read of one; it cannot be picked. */
  readonly tooLong: string;
  /** The responder whose conversations take a skill as a chip. */
  readonly responder: string;
  pick(chip: SkillChip): void;
}

export const SKILLS_SLASH_SOURCE = 'assistant.prompts';

const OWN_WORDS = ['skills', 'prompts'];

/** The skills a `/word` lists: all for `/` and for `/skills` or `/prompts`; else those with the word in name, line, path or plugin, a name that begins with it first. */
export function skillsForQuery(skills: readonly SkillView[], query: string): readonly SkillView[] {
  const q = foldText(query.trim());
  if (q === '' || OWN_WORDS.includes(q)) {
    return skills;
  }
  const rank = ({ name, line, path, from = '' }: SkillView): number => (foldText(name).startsWith(q) ? 0 : foldText(name).includes(q) ? 1 : [line, path, from].some((part) => foldText(part).includes(q)) ? 2 : 3);
  return [0, 1, 2].flatMap((wanted) => skills.filter((skill) => rank(skill) === wanted));
}

function itemOf(skill: SkillView, from: SkillsLoad, own: boolean): SlashItem[] {
  const { vaultId, path, name, line, body } = skill;
  const draft = skill.kind === 'skill' && skill.state === 'draft';
  if ((draft || skill.from !== undefined) && skill.tooLong === true) {
    return [{ label: name, description: from.tooLong }];
  }
  const said = draft ? from.draft : [skill.from ?? '', line].filter((part) => part !== '').join(' · ');
  const row = { label: name, ...(said === '' ? {} : { description: said }) };
  if (skill.kind === 'skill' && own) {
    return [{ ...row, run: () => from.pick({ vaultId, path, name, ...(draft ? { draft: true as const } : {}) }) }];
  }
  // Who reads another conversation is not known here, so a skill of a private folder does not go into its input.
  return skill.kind === 'skill' && skill.private ? [] : [{ ...row, insert: body }];
}

export function skillsSlashSource(label: string, from: SkillsLoad): SlashSource {
  return {
    id: SKILLS_SLASH_SOURCE,
    label,
    order: 50,
    items: async (query, context) => {
      // Read for every word: what is inserted is the text the file has now. What a plugin brings is no model's before he agreed to it.
      const skills = (await from.load()).filter((skill) => skill.from === undefined || skill.state !== 'draft');
      if (skills.length === 0) {
        return OWN_WORDS.some((word) => word.startsWith(query.toLowerCase())) ? [{ label: from.empty }] : [];
      }
      return skillsForQuery(skills, query).flatMap((skill) => itemOf(skill, from, context.responderId === from.responder));
    },
  };
}
