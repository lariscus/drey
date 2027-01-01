import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import type { RegisteredSkills, RuledWorkspace } from '../../../packages/workspace/src/registered';
import { parseAgreed, type AgreedPackage, type PackageSkill } from '../../../shared/agent-plugins';
import { judgeOutside } from '../../../shared/node/outside-path';
import { filesBeside } from '../../../shared/node/skill-folder';
import type { AgentSkill, AgentSkillView } from '../../../shared/plugin-api/skills';
import { givenText, parseSkill, SKILL_FILE } from '../../../shared/skills';
import { headOf, isGone, said, withheld, type Found, type ReadFile } from './agent-skill-text';

/** A skill that is none of his own files. `source`: the folder on the disk it was agreed to from, whose marks count; absent: it has none. */
interface Packaged {
  readonly folder: string;
  readonly from: string;
  readonly skill: PackageSkill;
  /** Which package it is of. */
  readonly of: string;
  readonly source?: string;
}

const folderOf = ({ path: at }: PackageSkill): string => at.split('/').at(-2) ?? '';
const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/**
 * The skills for an agent that are not files of the owner's own (ADR-0235): those a running plugin brings, as part of
 * it, then those of the packages he agreed to, in the copy he agreed to. The first of a name counts.
 */
export class PackagedForAgents {
  constructor(private readonly readFile: ReadFile) {}

  /** `own`: the names of his own skills, which none of these stands in for. */
  async all(workspaces: readonly RuledWorkspace[], skills: RegisteredSkills, own: readonly string[]): Promise<readonly AgentSkillView[]> {
    const found = [...(await this.brought(skills)), ...((await this.agreed(skills)) ?? [])];
    const first = found.filter((one, i) => !own.some((name) => sameName(name, one.folder)) && found.findIndex((other) => sameName(other.folder, one.folder)) === i);
    return Promise.all(first.map(async (one) => (await this.lookAt(workspaces, one)).view));
  }

  /** Null: there is none of this name. */
  async one(workspaces: readonly RuledWorkspace[], skills: RegisteredSkills, folder: string): Promise<AgentSkill | null> {
    const agreed = await this.agreed(skills);
    const found = [...(await this.brought(skills, folder)), ...(agreed ?? [])].find((one) => sameName(one.folder, folder));
    if (found === undefined) {
      return agreed === null ? withheld('unknown', `${skills.agreed} cannot be read`) : null;
    }
    return (await this.lookAt(workspaces, found)).skill;
  }

  /** What lies in the plugins' folders now: it came with the plugin, and a new version of the plugin brings its own. */
  private async brought({ brought = [] }: RegisteredSkills, wanted?: string): Promise<readonly Packaged[]> {
    const all = await Promise.all(
      brought.map(async ({ title, folder: root }) => {
        const names = (await fsp.readdir(root).catch((): string[] => [])).filter((name) => wanted === undefined || sameName(name, wanted));
        return Promise.all(
          names.sort().map(async (folder): Promise<readonly Packaged[]> => {
            const text = await this.readFile(path.join(root, folder, SKILL_FILE)).catch(() => null);
            return text === null ? [] : [{ folder, from: title, of: `plugin ${title}`, skill: { path: `skills/${folder}/${SKILL_FILE}`, text, files: (await filesBeside(path.join(root, folder))).files } }];
          }),
        );
      }),
    );
    return all.flat(2);
  }

  /** Null: what he agreed to cannot be read. */
  private async agreed({ agreed: file }: RegisteredSkills): Promise<readonly Packaged[] | null> {
    const text = file === undefined ? '[]' : await this.readFile(file).catch((error: unknown) => (isGone(error) ? '[]' : null));
    const packages = text === null ? null : parseAgreed(text);
    return packages === null ? null : packages.filter(isForAgents).flatMap(({ title, folder, origin, skills }) => skills.map((skill) => ({ folder: folderOf(skill), from: title, of: `package ${folder}`, skill, ...(origin === undefined ? { source: folder } : {}) })));
  }

  private async lookAt(workspaces: readonly RuledWorkspace[], { folder, from, skill, of, source }: Packaged): Promise<Found> {
    const view = { folder, from, name: folder, line: '' };
    /** Judged at each call by the folder it was agreed to from, whatever is there now. */
    const closedAt = async (at: string, mayReadPrivate = false): Promise<boolean> => source !== undefined && (await judgeOutside(workspaces, path.join(source, at), mayReadPrivate)).refusal !== null;
    try {
      if (await closedAt(skill.path)) {
        const why = (await closedAt(skill.path, true)) ? 'closed' : 'private';
        return { skill: withheld(why), view: { ...view, withheld: why } };
      }
      const beside = skill.path.slice(0, skill.path.lastIndexOf('/') + 1);
      const closed = await Promise.all((skill.files ?? []).map((file) => closedAt(beside + file.path)));
      const files = (skill.files ?? []).filter((_, i) => !closed[i]).map((file) => ({ path: file.path, text: givenText(file.text) }));
      const head = headOf(skill.path, skill.text);
      return { skill: { given: true, folder, ...head, text: givenText(parseSkill(skill.path, skill.text).body), files, source: of }, view: { ...view, ...head } };
    } catch (error) {
      return { skill: withheld('unknown', said(error)), view: { ...view, withheld: 'unknown' } };
    }
  }
}

/** A skill of a plugin that he gave Pia is there for agents already, with the plugin. */
const isForAgents = ({ enabled, origin }: AgreedPackage): boolean => enabled && origin?.kind !== 'plugin';
