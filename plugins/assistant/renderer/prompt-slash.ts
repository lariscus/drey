import type { SkillView, SlashItem, SlashSource } from '../../../shared/plugin-api/renderer';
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
  /** The responder whose conversations take a skill as a chip. */
  readonly responder: string;
  pick(chip: SkillChip): void;
}

export const SKILLS_SLASH_SOURCE = 'assistant.prompts';

/** The skills a `/word` lists: all for a prefix of `skills` or `prompts`, else those with the word in name, line or path. */
export function skillsForQuery(skills: readonly SkillView[], query: string): readonly SkillView[] {
  const q = query.trim().toLowerCase();
  const all = 'skills'.startsWith(q) || 'prompts'.startsWith(q);
  return all ? skills : skills.filter(({ name, line, path }) => [name, line, path].some((part) => part.toLowerCase().includes(q)));
}

function itemOf(skill: SkillView, from: SkillsLoad, own: boolean): SlashItem[] {
  const { vaultId, path, name, line, body } = skill;
  const draft = skill.kind === 'skill' && skill.state === 'draft';
  const row = { label: name, ...(draft ? { description: from.draft } : line === '' ? {} : { description: line }) };
  if (skill.kind === 'skill' && own) {
    return [{ ...row, run: () => from.pick({ vaultId, path, name, ...(draft ? { draft: true as const } : {}) }) }];
  }
  // Who reads another conversation is not known here, so a skill of a private folder does not go into its input.
  return skill.kind === 'skill' && skill.private ? [] : [{ ...row, insert: body }];
}

export function skillsSlashSource(label: string, from: SkillsLoad): SlashSource {
  let held: { readonly query: string; readonly skills: Promise<readonly SkillView[]> } | null = null;
  // Read when the menu opens and kept while he types on: nothing tells of a file another program changed.
  const read = (query: string): Promise<readonly SkillView[]> => {
    const goesOn = held !== null && query !== '' && query.startsWith(held.query);
    held = { query: goesOn ? held!.query : query, skills: goesOn ? held!.skills : from.load() };
    return held.skills;
  };
  return {
    id: SKILLS_SLASH_SOURCE,
    label,
    order: 50,
    items: async (query, context) => {
      const skills = await read(query);
      if (skills.length === 0) {
        return skillsForQuery([], query).length === 0 && ('skills'.startsWith(query.toLowerCase()) || 'prompts'.startsWith(query.toLowerCase())) ? [{ label: from.empty }] : [];
      }
      return skillsForQuery(skills, query).flatMap((skill) => itemOf(skill, from, context.responderId === from.responder));
    },
  };
}
