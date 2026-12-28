import type { GivenSkill, PluginSkills, SkillPlace, SkillReader } from '../../shared/plugin-api/skills';
import { givenText, isTooLong, nameKey, offerLine, parseSkill } from '../../shared/skills';
import { offeredOf, sourcesOf, type ShelvedSkill, type SkillHome, type SkillShelf } from './skill-shelf';

export interface SkillReaderDeps {
  readonly shelf: SkillShelf;
  /** The skills of the folders he connected (ADR-0204), behind his own ones. */
  readonly packaged?: () => Promise<readonly ShelvedSkill[]>;
  /** Where a new skill goes. */
  readonly home: () => SkillHome | null;
  /** The text of an open tab with what is not saved yet; null: no tab has the file. */
  readonly openText?: (vaultId: string, path: string) => Promise<string | null>;
}

/** `ctx.skills` (SDK 1.250): what a model may have of the skills. It reads and never puts anything into use. */
export function skillReader({ shelf, packaged = async () => [], home, openText }: SkillReaderDeps): PluginSkills {
  const find = async (at: SkillPlace): Promise<ShelvedSkill | null> => (await shelf.find(at)) ?? (await packaged()).find(({ vaultId, path }) => vaultId === at.vaultId && path === at.path) ?? null;
  /** Every skill that goes along for this reader, its folder judged now. */
  const inReach = async ({ mayReadPrivate }: SkillReader): Promise<readonly ShelvedSkill[]> => {
    const open: ShelvedSkill[] = [];
    for (const skill of [...(await shelf.shelved()), ...(await packaged())]) {
      if (skill.version !== null && skill.byItself && (await shelf.verdict(skill, mayReadPrivate)).closed === null) {
        open.push(skill);
      }
    }
    return offeredOf(open).flatMap(({ skill, left }) => (left === undefined ? [skill] : []));
  };
  const give = async (skill: ShelvedSkill, { mayReadPrivate, draft }: SkillReader & { readonly draft?: boolean }): Promise<GivenSkill | null> => {
    const verdict = await shelf.verdict(skill, mayReadPrivate);
    const text = draft === true ? parseSkill(skill.path, (await openText?.(skill.vaultId, skill.path)) ?? skill.fileText) : skill.version;
    if (verdict.closed !== null || text === null || isTooLong(text.body)) {
      return null;
    }
    const { vaultId, path } = skill;
    // A draft is made from the version in use, so it holds what others wrote there too.
    const foreign = sourcesOf({ foreign: [...(skill.version?.foreign ?? []), ...(draft === true ? skill.foreign : [])] }, verdict);
    return { vaultId, path, name: text.name, text: givenText(text.body), ...(draft === true ? { draft: true as const } : {}), private: verdict.private, foreign };
  };
  return {
    home,
    offered: async (reader) => (await inReach(reader)).map((skill) => offerLine(skill.version!)),
    read: async (name, reader) => {
      const skill = (await inReach(reader)).find(({ version }) => nameKey(version!.name) === nameKey(name));
      return skill === undefined ? null : give(skill, reader);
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
