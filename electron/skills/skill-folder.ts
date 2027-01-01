import { isUtf8 } from 'node:buffer';
import { promises as fsp, type Dirent } from 'node:fs';
import * as path from 'node:path';
import { hasOtherNames } from '../../packages/workspace/src/deny/linked-file';
import { deniedPath } from '../../shared/read-deny';
import { isCommentFile } from '../../shared/review';
import { SKILL_FILE, type SkillFile, type SkillFileLeft, type SkillFolder } from '../../shared/skills';

/** Past this a file is no text anybody looks through before he agrees to it; it is not loaded into memory. As for the files of a plugin folder. */
const FILE_MAX = 1024 * 1024;

/** The text of a file, or why it is not taken along. */
async function textOf(file: string): Promise<Pick<SkillFile, 'text'> | Pick<SkillFileLeft, 'why'>> {
  try {
    const stat = await fsp.stat(file);
    if (stat.size > FILE_MAX || hasOtherNames(stat)) {
      return { why: stat.size > FILE_MAX ? 'large' : 'linked' };
    }
    const bytes = await fsp.readFile(file);
    const text = isUtf8(bytes) ? new TextDecoder().decode(bytes) : null;
    return text === null || text.includes('\u0000') ? { why: 'binary' } : { text };
  } catch {
    return { why: 'unreadable' };
  }
}

/** Neither hidden files nor links, no comments of a file, and nothing that is never read (keys, git's own folder, installed packages). */
const counts = (rel: string, entry: Dirent): boolean => !entry.name.startsWith('.') && !isCommentFile(rel) && deniedPath(rel)?.reason !== 'secret';

/** What belongs to the skill in `folder` (absolute), all that lies below it but its `SKILL.md`, by the paths from there: the text files, and the files that are left out. */
export async function filesBeside(folder: string, below = ''): Promise<SkillFolder> {
  const entries = await fsp.readdir(path.join(folder, below), { withFileTypes: true }).catch((): Dirent[] => []);
  const files: SkillFile[] = [];
  const left: SkillFileLeft[] = [];
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const rel = below === '' ? entry.name : `${below}/${entry.name}`;
    if (!counts(rel, entry) || rel.toLowerCase() === SKILL_FILE.toLowerCase()) {
      continue;
    }
    if (entry.isDirectory()) {
      const inside = await filesBeside(folder, rel);
      files.push(...inside.files);
      left.push(...inside.left);
    }
    if (entry.isFile()) {
      const read = deniedPath(rel) === null ? await textOf(path.join(folder, rel)) : { why: 'binary' as const };
      if ('text' in read) {
        files.push({ path: rel, ...read });
      } else {
        left.push({ path: rel, ...read });
      }
    }
  }
  return { files, left };
}
