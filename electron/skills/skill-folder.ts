import { promises as fsp, type Dirent } from 'node:fs';
import * as path from 'node:path';
import { hasOtherNames } from '../../packages/workspace/src/deny/linked-file';
import { deniedPath } from '../../shared/read-deny';
import { isCommentFile } from '../../shared/review';
import { SKILL_FILE, type SkillFile } from '../../shared/skills';

/** Past this a file is no text anybody looks through before he agrees to it; it is not loaded into memory. As for the files of a plugin folder. */
const FILE_MAX = 1024 * 1024;

/** The text of a file; null: it is none, or one that is not taken along. */
async function textOf(file: string): Promise<string | null> {
  try {
    const stat = await fsp.stat(file);
    if (stat.size > FILE_MAX || hasOtherNames(stat)) {
      return null;
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await fsp.readFile(file));
    return text.includes('\u0000') ? null : text;
  } catch {
    return null;
  }
}

/** Neither hidden files nor links, no comments of a file, and nothing that is never read (keys, git's own folder, installed packages). */
const taken = (rel: string, entry: Dirent): boolean => !entry.name.startsWith('.') && !isCommentFile(rel) && deniedPath(rel) === null;

/** The text files that belong to the skill in `folder` (absolute), all that lie below it but its `SKILL.md`, by their paths from there. */
export async function filesBeside(folder: string, below = ''): Promise<readonly SkillFile[]> {
  const entries = await fsp.readdir(path.join(folder, below), { withFileTypes: true }).catch((): Dirent[] => []);
  const files: SkillFile[] = [];
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const rel = below === '' ? entry.name : `${below}/${entry.name}`;
    if (!taken(rel, entry) || rel.toLowerCase() === SKILL_FILE.toLowerCase()) {
      continue;
    }
    if (entry.isDirectory()) {
      files.push(...(await filesBeside(folder, rel)));
    }
    const text = entry.isFile() ? await textOf(path.join(folder, rel)) : null;
    if (text !== null) {
      files.push({ path: rel, text });
    }
  }
  return files;
}
