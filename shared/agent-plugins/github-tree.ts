import { SKILL_FILE } from '../skills';
import { hidesSigns } from '../visible-text';
import type { PackageFinding } from './form';
import { collidingPath, isPortableName, isPortablePath, portableKey } from './portable-path';

/** Nobody reads the texts of more skills before he agrees to all of them: a repository with hundreds was given by mistake. A folder of it can be named instead. */
export const SKILLS_MAX = 50;

/** One entry of a repository's file tree; `link`: a symbolic link, whose text is where it leads. */
export interface TreeEntry {
  readonly path: string;
  readonly kind: 'file' | 'link' | 'other';
  readonly size: number;
}

/** A skill folder of the tree, with its files by their paths from there. */
export interface FoundSkill {
  /** In the repository; '' is its root. */
  readonly folder: string;
  readonly name: string;
  readonly files: readonly { readonly path: string; readonly size: number }[];
  readonly links: readonly string[];
}

export interface TreeSkills {
  readonly skills: readonly FoundSkill[];
  readonly findings: readonly PackageFinding[];
}

const parentOf = (file: string): string => file.slice(0, Math.max(0, file.lastIndexOf('/')));
const isInside = (path: string, folder: string): boolean => folder === '' || path.startsWith(`${folder}/`);

/**
 * Every skill folder under `path`: one with a `SKILL.md`, the topmost where they lie in each other. It is called by
 * its folder's name, and by the repository's where the root is the skill. A skill with a name or a path that is no
 * safe one is left out whole, and named. So is a link that may stand for a skill: it is not followed.
 */
export function skillsInTree(entries: readonly TreeEntry[], path: string, repo: string): TreeSkills {
  const inside = entries.filter((entry) => entry.kind !== 'other' && isInside(entry.path, path));
  const folders = inside.filter((entry) => entry.kind === 'file' && (entry.path === SKILL_FILE || entry.path.endsWith(`/${SKILL_FILE}`))).map((entry) => parentOf(entry.path));
  const tops = folders.filter((folder) => !folders.some((other) => other !== folder && isInside(folder, other))).sort();
  const skills: FoundSkill[] = [];
  const findings: PackageFinding[] = [];
  for (const folder of tops) {
    const skill = skillAt(inside, folder, repo);
    const problem = problemOf(skill, skills);
    if (problem === null) {
      skills.push(skill);
    } else {
      findings.push(problem);
    }
  }
  return { skills, findings: [...findings, ...linkedSkills(entries, path, tops)] };
}

/** The links outside every skill that stand for a `SKILL.md`, for a folder by their name, or for the place itself. */
function linkedSkills(entries: readonly TreeEntry[], path: string, tops: readonly string[]): readonly PackageFinding[] {
  const mayBeSkill = (at: string): boolean => at === path || /(?:^|\/)(?:SKILL\.md|[^./]*\p{Ll}[^./]*)$/u.test(at);
  return entries.filter((entry) => entry.kind === 'link' && (entry.path === path || isInside(entry.path, path)) && mayBeSkill(entry.path) && !tops.some((top) => isInside(entry.path, top))).map((entry) => ({ at: entry.path, reason: 'linked' }));
}

function skillAt(inside: readonly TreeEntry[], folder: string, repo: string): FoundSkill {
  const own = inside.filter((entry) => isInside(entry.path, folder)).map((entry) => ({ ...entry, path: folder === '' ? entry.path : entry.path.slice(folder.length + 1) }));
  return {
    folder,
    name: folder === '' ? repo : folder.slice(folder.lastIndexOf('/') + 1),
    files: own.filter(({ kind }) => kind === 'file').map(({ path, size }) => ({ path, size })),
    links: own.filter(({ kind }) => kind === 'link').map(({ path }) => path),
  };
}

function problemOf({ folder, name, files }: FoundSkill, before: readonly FoundSkill[]): PackageFinding | null {
  const at = folder === '' ? name : folder;
  if (!isPortableName(name) || name.startsWith('.')) {
    return { at, reason: 'bad-name' };
  }
  const bad = files.find((file) => !isPortablePath(file.path))?.path ?? collidingPath(files.map((file) => file.path));
  if (bad !== null) {
    return { at: `${at}/${bad}`, reason: 'bad-name' };
  }
  const unseen = hidesSigns(name) ? '' : files.find((file) => hidesSigns(file.path))?.path;
  if (unseen !== undefined) {
    return { at: unseen === '' ? at : `${at}/${unseen}`, reason: 'hidden-signs' };
  }
  if (before.some((one) => portableKey(one.name) === portableKey(name))) {
    return { at, reason: 'same-name' };
  }
  return before.length >= SKILLS_MAX ? { at, reason: 'too-many' } : null;
}
