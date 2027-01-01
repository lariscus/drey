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
import type { AgentSkill, AgentSkills, AgentSkillView, SkillWithheld } from '../../../shared/plugin-api/skills';
import { givenText, onOneLine, parseSkill, parseSkillRecords, sameSkillText, SKILL_FILE, type SkillVersion } from '../../../shared/skills';

type ReadFile = (file: string) => Promise<string>;
type Withheld = Extract<AgentSkill, { given: false }>;
/** A skill where it lies: the workspace, and the names its folder has. */
type Home = { readonly workspace: RuledWorkspace; readonly main: string; readonly skills: RegisteredSkills };
type Found = { readonly skill: AgentSkill; readonly view: AgentSkillView };

const NO_WORKSPACE = 'there is no workspace yet, and agents get skills from a workspace';
const NOT_SAID = 'Drey has not told Drey Service where the skills lie: open Drey once';
const withheld = (why: SkillWithheld, detail?: string): Withheld => ({ given: false, withheld: why, ...(detail === undefined ? {} : { detail }) });
const said = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const isGone = (error: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '');
const isThere = (file: string): Promise<boolean> => fsp.access(file).then(() => true, () => false);
/** One folder's name and no way out of the prompts folder. */
const isFolderName = (name: string): boolean => name !== '' && !/^\.+$|[\\/:]/.test(name);

export class SkillsForAgents implements AgentSkills {
  /** `sent`: the workspaces as Drey hands them over (`workspaces.registered`). */
  constructor(
    private readonly sent: () => Promise<unknown>,
    private readonly readFile: ReadFile = (file) => fsp.readFile(file, 'utf8'),
  ) {}

  async forAgents(): Promise<readonly AgentSkillView[]> {
    const { workspaces, homes } = await this.known();
    const views = await Promise.all(homes.map(async (home) => Promise.all((await foldersOf(home)).map((folder) => this.lookAt(workspaces, home, folder)))));
    return views.flat().flatMap(({ skill, view }) => (!skill.given && skill.withheld === 'missing' ? [] : [view])).sort((a, b) => a.name.localeCompare(b.name));
  }

  async forAgent(folder: string, workspace: string | null): Promise<AgentSkill> {
    try {
      const { workspaces, homes } = await this.known();
      const own = homes.filter((home) => home.workspace.id === workspace);
      const near = [...own, ...homes.filter((home) => home.workspace.notes !== undefined && !own.includes(home))];
      const look = async (some: readonly Home[]): Promise<readonly AgentSkill[]> => (isFolderName(folder) ? Promise.all(some.map(async (home) => (await this.lookAt(workspaces, home, folder)).skill)) : []);
      const isSkill = (skill: AgentSkill): boolean => skill.given || skill.withheld !== 'missing';
      const found = await look(near);
      const there = found.find(({ given }) => given) ?? found.find(isSkill);
      return there ?? withheld((await look(homes.filter((home) => !near.includes(home)))).some(isSkill) ? 'elsewhere' : 'missing');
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
    const fileText = await this.readFile(path.join(home.main, at)).catch((error: unknown) => withheld(isGone(error) ? 'missing' : 'unknown', isGone(error) ? undefined : said(error)));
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
    return { skill: { given: true, folder, ...head, text: givenText(parseSkill(at, version.text).body), files }, view: { ...view, ...head } };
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

  /** The version in use. One whose file was seen deleted counts again only with the text that was in use. */
  private async versionOf({ skills }: Home, at: string, fileText: string): Promise<SkillVersion | Withheld> {
    const text = await this.readFile(skills.records).catch((error: unknown) => (isGone(error) ? '[]' : null));
    const records = text === null ? null : parseSkillRecords(text);
    if (records === null) {
      return withheld('unknown', `${skills.records} cannot be read`);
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

/** Name and line as the list of the skills has them, without the signs no view shows. */
function headOf(at: string, text: string): { readonly name: string; readonly line: string } {
  const { name, line } = parseSkill(at, text);
  return { name: onOneLine(givenText(name)), line: onOneLine(givenText(line)) };
}

/** The folders of a prompts folder; none while it cannot be reached. */
async function foldersOf({ main, skills }: Home): Promise<readonly string[]> {
  return fsp.readdir(path.join(main, skills.folder)).catch(() => []);
}
