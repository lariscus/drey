/**
 * The owner's skills for an agent (ADR-0235), in Drey and in Drey Service alike: the version he put into use (ADR-0181)
 * out of Drey's own data, and whether an agent may have it, judged by the marks as they are at the call. It reads and
 * writes nothing, so it works while no Drey runs.
 */
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import type { RegisteredSkills, RuledWorkspace } from '../../../packages/workspace/src/registered';
import { currentLists } from '../../../packages/workspace/src/registered-lists';
import { judgeOutside } from '../../../shared/node/outside-path';
import type { AgentSkill, AgentSkills, AgentSkillView } from '../../../shared/plugin-api/skills';
import { givenText, parseSkill, parseSkillRecords, sameSkillText, SKILL_FILE, type SkillRecord, type SkillVersion } from '../../../shared/skills';
import { headOf, isGone, said, withheld, type Found, type ReadFile, type Withheld } from './agent-skill-text';
import { PackagedForAgents } from './packaged-for-agents';

/** A skill where it lies: the workspace, and the names its folder has. */
type Home = { readonly workspace: RuledWorkspace; readonly main: string; readonly skills: RegisteredSkills };

const NO_WORKSPACE = 'there is no workspace yet, and agents get skills from a workspace';
const NOT_SAID = 'Drey has not told Drey Service where the skills lie: open Drey once';
const isThere = (file: string): Promise<boolean> => fsp.access(file).then(() => true, () => false);
const isSkill = (skill: AgentSkill): boolean => skill.given || skill.withheld !== 'missing';
/** One folder's name and no way out of the prompts folder. */
const isFolderName = (name: string): boolean => name !== '' && !/^\.+$|[\\/:]/.test(name);

export class SkillsForAgents implements AgentSkills {
  private readonly packaged: PackagedForAgents;

  /** `sent`: the workspaces as Drey hands them over (`workspaces.registered`). */
  constructor(
    private readonly sent: () => Promise<unknown>,
    private readonly readFile: ReadFile = (file) => fsp.readFile(file, 'utf8'),
  ) {
    this.packaged = new PackagedForAgents(readFile);
  }

  async forAgents(): Promise<readonly AgentSkillView[]> {
    const { workspaces, homes } = await this.known();
    const views = await Promise.all(homes.map(async (home) => Promise.all((await this.foldersOf(home)).map((folder) => this.lookAt(workspaces, home, folder)))));
    const own = views.flat().flatMap(({ skill, view }) => (isSkill(skill) ? [view] : []));
    return [...own, ...(await this.packaged.all(workspaces, homes[0]!.skills, own.map(({ folder }) => folder)))].sort((a, b) => a.name.localeCompare(b.name));
  }

  async forAgent(folder: string, workspace: string | null): Promise<AgentSkill> {
    try {
      const { workspaces, homes } = await this.known();
      const own = homes.filter((home) => home.workspace.id === workspace);
      const near = [...own, ...homes.filter((home) => home.workspace.notes !== undefined && !own.includes(home))];
      const look = async (some: readonly Home[]): Promise<readonly AgentSkill[]> => (isFolderName(folder) ? Promise.all(some.map(async (home) => (await this.lookAt(workspaces, home, folder)).skill)) : []);
      const found = await look(near);
      const there = found.find(({ given }) => given) ?? found.find(isSkill);
      if (there !== undefined) {
        return there;
      }
      // His own one of a name is never replaced by one of others, also while no agent gets it here.
      const elsewhere = (await look(homes.filter((home) => !near.includes(home)))).some(isSkill);
      return elsewhere ? withheld('elsewhere') : ((await this.packaged.one(workspaces, homes[0]!.skills, folder)) ?? withheld('missing'));
    } catch (error) {
      return withheld('unknown', said(error));
    }
  }

  /** The workspaces with their marks as the disk has them now. Rejects when it is not known which there are. */
  private async known(): Promise<{ readonly workspaces: readonly RuledWorkspace[]; readonly homes: readonly Home[] }> {
    const workspaces = await currentLists(await this.sent(), this.readFile);
    if (workspaces.length === 0) {
      throw new Error(NO_WORKSPACE);
    }
    // The main folder is the first one: a list without it does not read.
    const homes = workspaces.flatMap((workspace): Home[] => (workspace.skills === undefined ? [] : [{ workspace, main: workspace.sources[0]!.path, skills: workspace.skills }]));
    if (homes.length === 0) {
      throw new Error(NOT_SAID);
    }
    return { workspaces, homes };
  }

  private async lookAt(workspaces: readonly RuledWorkspace[], home: Home, folder: string): Promise<Found> {
    const at = `${home.skills.folder}/${folder}/${SKILL_FILE}`;
    const { id, name } = home.workspace;
    const view = { folder, workspace: { id, name }, name: folder, line: '' };
    const fileText = await this.readFile(path.join(home.main, at)).catch((error: unknown) => (isGone(error) ? this.notThere(home, at) : withheld('unknown', said(error))));
    if (typeof fileText !== 'string') {
      return { skill: fileText, view: { ...view, withheld: fileText.withheld } };
    }
    const closed = await this.closedAt(workspaces, home, at);
    const version = closed ?? (await this.versionOf(home, at, fileText));
    if ('given' in version) {
      const shown = version.withheld === 'draft' ? headOf(at, fileText) : {};
      return { skill: version, view: { ...view, ...shown, withheld: version.withheld } };
    }
    const head = headOf(at, version.text);
    const files = await this.openFiles(workspaces, home, at, version);
    return { skill: { given: true, folder, ...head, text: givenText(parseSkill(at, version.text).body), files, source: `workspace ${id}` }, view: { ...view, ...head } };
  }

  /** Why no agent may have what lies at `at`; null: one may. Judged by the lists of every workspace that holds the place, where it really lies among them. */
  private async closedAt(workspaces: readonly RuledWorkspace[], { workspace, main }: Home, at: string): Promise<Withheld | null> {
    if (workspace.piaUnreadable === true || workspace.denyUnreadable === true) {
      return withheld('unknown', workspace.listsProblem ?? `the access lists of ${workspace.name} do not read`);
    }
    const file = path.join(main, at);
    if ((await judgeOutside(workspaces, file, false)).refusal === null) {
      return null;
    }
    return withheld((await judgeOutside(workspaces, file, true)).refusal === null ? 'private' : 'closed');
  }

  /** No file at `at`: none is there, or its whole folder cannot be reached and a version of it is in use. */
  private async notThere(home: Home, at: string): Promise<Withheld> {
    const mayBeThere = !(await isThere(home.main)) && (await this.inUse(home)).some((path) => path.toLowerCase() === at.toLowerCase());
    return mayBeThere ? withheld('unknown', `${home.main} cannot be reached`) : withheld('missing');
  }

  /** The folders of a prompts folder; while it cannot be reached, those with a version in use. */
  private async foldersOf(home: Home): Promise<readonly string[]> {
    const { main, skills } = home;
    const names = await fsp.readdir(path.join(main, skills.folder)).catch(() => null);
    if (names !== null || (await isThere(main))) {
      return names ?? [];
    }
    const before = `${skills.folder}/`.toLowerCase();
    return (await this.inUse(home)).filter((at) => at.toLowerCase().startsWith(before)).map((at) => at.slice(before.length).split('/')[0]!);
  }

  /** The places of the versions in use whose files were there when Drey looked last. */
  private async inUse(home: Home): Promise<readonly string[]> {
    return ((await this.records(home)) ?? []).flatMap(({ path: at, version }) => (version === undefined || version.missing === true ? [] : [at]));
  }

  private async records({ skills }: Home): Promise<readonly SkillRecord[] | null> {
    const text = await this.readFile(skills.records).catch((error: unknown) => (isGone(error) ? '[]' : null));
    return text === null ? null : parseSkillRecords(text);
  }

  /** The version in use. One whose file was seen deleted counts again only with the text that was in use. */
  private async versionOf(home: Home, at: string, fileText: string): Promise<SkillVersion | Withheld> {
    const records = await this.records(home);
    if (records === null) {
      return withheld('unknown', `${home.skills.records} cannot be read`);
    }
    const version = records.find((record) => record.path.toLowerCase() === at.toLowerCase())?.version;
    return version === undefined || (version.missing === true && !sameSkillText(version.text, fileText)) ? withheld('draft') : version;
  }

  /** The files of the version, but those at a place that is closed by now, and those that are not at their place any more: nobody knows what is marked where they lie. */
  private async openFiles(workspaces: readonly RuledWorkspace[], home: Home, at: string, { files = [] }: SkillVersion): Promise<SkillVersion['files'] & object> {
    const folder = at.slice(0, at.lastIndexOf('/') + 1);
    const isOpen = async (place: string): Promise<boolean> => (await isThere(path.join(home.main, place))) && (await this.closedAt(workspaces, home, place)) === null;
    const open = await Promise.all(files.map((file) => isOpen(folder + file.path)));
    return files.filter((_, i) => open[i]).map((file) => ({ path: file.path, text: givenText(file.text) }));
  }
}
