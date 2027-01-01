import type { GivenSkill, ModelSkills, SkillPlace, SkillReader } from '../../shared/plugin-api/skills';
import { givenText, isTooLong, nameKey, offered, offerLine, parseSkill } from '../../shared/skills';
import { offeredOf, sourcesOf, type ShelvedSkill, type SkillHome, type SkillShelf } from './skill-shelf';

export interface SkillReaderDeps {
  readonly shelf: SkillShelf;
  /** The skills of the packages he agreed to (ADR-0204), behind his own ones. */
  readonly packaged?: () => Promise<readonly ShelvedSkill[]>;
  /** Where a new skill goes. */
  readonly home: () => SkillHome | null;
  /** The text of an open tab with what is not saved yet; null: no tab has the file. */
  readonly openText?: (vaultId: string, path: string) => Promise<string | null>;
}

/** `ctx.skills` (SDK 1.250): what a model may have of the skills. It reads and never puts anything into use. */
export function skillReader({ shelf, packaged = async () => [], home, openText }: SkillReaderDeps): ModelSkills {
  const find = async (at: SkillPlace): Promise<ShelvedSkill | null> => (await shelf.find(at)) ?? (await packaged()).find(({ vaultId, path }) => vaultId === at.vaultId && path === at.path) ?? null;
  /** Every skill that goes along for this reader, with its line or by its name alone, its folder judged now. */
  const inReach = async ({ mayReadPrivate }: SkillReader): Promise<ReturnType<typeof offeredOf>> => {
    const open: ShelvedSkill[] = [];
    for (const skill of [...(await shelf.shelved()), ...(await packaged())]) {
      if (skill.version !== null && skill.byItself && (await shelf.verdict(skill, mayReadPrivate)).closed === null) {
        open.push(skill);
      }
    }
    return offeredOf(open).filter(({ left }) => left !== 'same-name');
  };
  const give = async (skill: ShelvedSkill, { mayReadPrivate, draft: wanted }: SkillReader & { readonly draft?: boolean }): Promise<GivenSkill | null> => {
    const verdict = await shelf.verdict(skill, mayReadPrivate);
    // Only a file of his own can be tried before it is in use.
    const draft = wanted === true && skill.from === undefined;
    const text = draft ? parseSkill(skill.path, (await openText?.(skill.vaultId, skill.path)) ?? skill.fileText) : skill.version;
    if (verdict.closed !== null || text === null || isTooLong(text.body)) {
      return null;
    }
    const { vaultId, path } = skill;
    // A draft is made from the version in use, so it holds what others wrote there too.
    const foreign = sourcesOf({ foreign: [...(skill.version?.foreign ?? []), ...(draft ? skill.foreign : [])] }, verdict);
    return { vaultId, path, name: text.name, text: givenText(text.body), ...(draft ? { draft: true as const } : {}), private: verdict.private, foreign };
  };
  return {
    home,
    offered: async (reader) => {
      const skills = await inReach(reader);
      const named = skills.filter(({ left }) => left === 'no-room').map(({ skill }) => offered(skill.version!).name);
      return [...skills.flatMap(({ skill, left }) => (left === undefined ? [offerLine(skill.version!)] : [])), ...(named.length === 0 ? [] : [`More of them, by name only: ${named.join('; ')}`])];
    },
    read: async (name, reader) => {
      const found = (await inReach(reader)).find(({ skill }) => nameKey(skill.version!.name) === nameKey(name));
      return found === undefined ? null : give(found.skill, reader);
    },
    pick: async (at, reader) => {
      const skill = await find(at);
      return skill === null ? null : give(skill, reader);
    },
    has: async (at, { mayReadPrivate }) => {
      const skill = await find(at);
      return skill !== null && (await shelf.verdict(skill, mayReadPrivate)).closed === null;
    },
    noteForeign: (at, sources) => shelf.noteForeign(at, sources),
  };
}
