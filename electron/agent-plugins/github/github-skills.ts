import { addressOf, githubPlace, HEAD, isVersion, newerRef, newestRef, refused, skillsInTree, titleOf, versionOf, type FoundSkill, type GithubPlace, type PackageFinding, type PackageOrigin, type PackageReading, type PackageSkill } from '../../../shared/agent-plugins';
import { belongsToSkill, FILE_MAX, textOf } from '../../../shared/node/skill-folder';
import { deniedPath } from '../../../shared/read-deny';
import { parseSkill, SKILL_FILE, type SkillFile } from '../../../shared/skills';
import { GithubError, type GithubClient } from './github-client';

export type GithubOrigin = Extract<PackageOrigin, { kind: 'github' }>;

/** What a skill may bring, held in memory and shown on one page: without an end, one repository could fill both. */
const FILES_MAX = 200;
const BYTES_MAX = 8 * 1024 * 1024;

type Pinned = Pick<GithubOrigin, 'ref' | 'commit'>;

/**
 * The skills of a repository on GitHub. Everything of one reading is from one commit, and it ends in memory: no file
 * is written, so no name of the repository ever is one on this computer.
 */
export class GithubSkills {
  constructor(private readonly github: GithubClient) {}

  /** What lies at a place; without `ref` at the highest version, or on the default branch where there are none. */
  read(place: GithubPlace & { readonly ref?: string }): Promise<PackageReading> {
    return this.answering(place, async () => this.at(place, place.ref ?? newestRef(await this.github.tagsOf(place))));
  }

  /** What came after the version he agreed to; null: nothing did. */
  newer(origin: GithubOrigin): Promise<PackageReading | null> {
    return this.answering(origin, async () => {
      if (isVersion(origin.ref)) {
        const ref = newerRef(origin, await this.github.tagsOf(origin));
        return ref === null ? null : this.at(origin, ref);
      }
      return (await this.github.commitOf(origin, origin.ref)).sha === origin.commit ? null : this.at(origin, origin.ref);
    });
  }

  private async answering<T>(place: GithubPlace, work: () => Promise<T>): Promise<T | ReturnType<typeof refused>> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof GithubError) {
        return refused(addressOf(place), error.reason);
      }
      throw error;
    }
  }

  private async at(place: GithubPlace, ref: string): Promise<PackageReading> {
    const { owner, repo, path } = place;
    const { sha: commit, tree } = await this.github.commitOf(place, ref);
    const { entries, truncated } = await this.github.treeOf(place, tree);
    const at = `${addressOf(place)}, ${ref === HEAD ? commit.slice(0, 7) : ref}`;
    if (truncated) {
      return refused(at, 'large');
    }
    const found = skillsInTree(entries, path, repo);
    const skills: PackageSkill[] = [];
    const findings: PackageFinding[] = [...found.findings];
    for (const one of found.skills) {
      const read = await this.skill(place, { ref, commit }, one);
      skills.push(...read.skills);
      findings.push(...read.findings);
    }
    if (skills.length === 0) {
      return findings[0] === undefined ? refused(at, 'no-skill') : { kind: 'refused', finding: findings[0] };
    }
    const origin: GithubOrigin = { kind: 'github', owner, repo, path, ref, commit };
    return { kind: 'read', value: { name: githubPlace(place), title: titleOf(place), version: versionOf(origin), skills, servers: [], origin }, findings };
  }

  private async skill(place: GithubPlace, { commit }: Pinned, { folder, name, files, links }: FoundSkill): Promise<{ readonly skills: readonly PackageSkill[]; readonly findings: readonly PackageFinding[] }> {
    const own = files.filter((file) => belongsToSkill(file.path)).map((file) => ({ ...file, why: deniedPath(file.path) !== null ? ('binary' as const) : file.size > FILE_MAX ? ('large' as const) : null }));
    const taken = own.filter(({ why }) => why === null);
    const at = folder === '' ? name : folder;
    if (taken.length > FILES_MAX || taken.reduce((sum, { size }) => sum + size, 0) > BYTES_MAX) {
      return { skills: [], findings: [{ at, reason: 'large' }] };
    }
    const read = await Promise.all(taken.map(async ({ path }) => ({ path, text: textOf(await this.github.fileOf(place, commit, folder === '' ? path : `${folder}/${path}`, FILE_MAX)) })));
    const findings: readonly PackageFinding[] = [
      ...links.map((path) => ({ path, reason: 'linked' as const })),
      ...own.flatMap(({ path, why }) => (why === null ? [] : [{ path, reason: why }])),
      ...read.flatMap(({ path, text }) => (typeof text === 'string' ? [] : [{ path, reason: text.why }])),
    ].map(({ path, reason }) => ({ at: `${at}/${path}`, reason }));
    const texts = read.flatMap(({ path, text }): SkillFile[] => (typeof text === 'string' ? [{ path, text }] : []));
    const text = texts.find((file) => file.path === SKILL_FILE)?.text;
    const beside = texts.filter((file) => file.path !== SKILL_FILE);
    // Its place among the skills of a package, whatever folder of the repository it lies in.
    const path = `skills/${name}/${SKILL_FILE}`;
    if (text === undefined) {
      return { skills: [], findings };
    }
    if (parseSkill(path, text).line === '') {
      return { skills: [], findings: [{ at: `${at}/${SKILL_FILE}`, reason: 'no-description' }] };
    }
    return { skills: [{ path, text, ...(beside.length === 0 ? {} : { files: beside }) }], findings };
  }
}
