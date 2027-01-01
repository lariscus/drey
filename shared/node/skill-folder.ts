import { isUtf8 } from 'node:buffer';
import { promises as fsp, type Dirent } from 'node:fs';
import * as path from 'node:path';
import { hasOtherNames } from '../../packages/workspace/src/deny/linked-file';
import { deniedPath } from '../read-deny';
import { isCommentFile } from '../review';
import { hidesSigns } from '../visible-text';
import { SKILL_FILE, type SkillFile, type SkillFileLeft, type SkillFolder } from '../skills';

/** Past this a file is no text anybody looks through before he agrees to it; it is not loaded into memory. */
export const FILE_MAX = 1024 * 1024;

/** The text in `bytes`, or why it is none; null: there was more than {@link FILE_MAX}. */
export function textOf(bytes: Uint8Array | null): string | { readonly why: 'binary' | 'large' } {
  const text = bytes !== null && isUtf8(bytes) ? new TextDecoder().decode(bytes) : null;
  return text === null || text.includes('\u0000') ? { why: bytes === null ? 'large' : 'binary' } : text;
}

/** The text of a file, or why it is not taken along. */
async function readText(file: string): Promise<string | Pick<SkillFileLeft, 'why'>> {
  try {
    const stat = await fsp.stat(file);
    return hasOtherNames(stat) ? { why: 'linked' } : textOf(stat.size > FILE_MAX ? null : await fsp.readFile(file));
  } catch {
    return { why: 'unreadable' };
  }
}

/** No hidden files, no comments of a file, and nothing that is never read (keys, git's own folder, installed packages). `path`: from the skill's folder. */
export const belongsToSkill = (path: string): boolean => !path.split('/').some((part) => part.startsWith('.')) && !isCommentFile(path) && deniedPath(path)?.reason !== 'secret';

/** What belongs to the skill in `folder` (absolute), all that lies below it but its `SKILL.md` and links, by the paths from there: the text files, and the files that are left out. */
export async function filesBeside(folder: string, below = ''): Promise<SkillFolder> {
  const entries = await fsp.readdir(path.join(folder, below), { withFileTypes: true }).catch((): Dirent[] => []);
  const files: SkillFile[] = [];
  const left: SkillFileLeft[] = [];
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const rel = below === '' ? entry.name : `${below}/${entry.name}`;
    if (!belongsToSkill(rel) || rel.toLowerCase() === SKILL_FILE.toLowerCase()) {
      continue;
    }
    if (hidesSigns(entry.name)) {
      left.push({ path: rel, why: 'hidden-signs' });
      continue;
    }
    if (entry.isDirectory()) {
      const inside = await filesBeside(folder, rel);
      files.push(...inside.files);
      left.push(...inside.left);
    }
    if (entry.isFile()) {
      const read = deniedPath(rel) === null ? await readText(path.join(folder, rel)) : { why: 'binary' as const };
      if (typeof read === 'string') {
        files.push({ path: rel, text: read });
      } else {
        left.push({ path: rel, ...read });
      }
    }
  }
  return { files, left };
}
