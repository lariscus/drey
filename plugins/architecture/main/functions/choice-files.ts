import path from 'node:path';
import { readGroup, readPicture, readSystem, type GroupChoice, type PictureChoice, type Read, type SystemChoice } from '../../shared/functions/choice';
import { askGit } from '../git';

export const GROUP_FILE = '.pictures.json';
export const PICTURE_FILE = '.picture.json';
const SYSTEM_FILE = /(^|\/)system\.picture\.json$/;
/** So many files are read; a project with more would keep git busy for long. */
const MOST = 400;
const MOST_TEXT = 400_000;
/** So many git processes run side by side. */
const AT_ONCE = 8;

export interface ChosenGroup {
  readonly file: string;
  readonly choice: Read<GroupChoice>;
  /** In the order of the group; `null` for one whose file is not there. */
  readonly pictures: readonly { readonly file: string; readonly choice: Read<PictureChoice> | null }[];
}

/** What somebody wrote for the pictures of a commit. */
export interface Choices {
  readonly system: { readonly file: string; readonly choice: Read<SystemChoice> } | null;
  readonly groups: readonly ChosenGroup[];
  /** Pictures that no group names. */
  readonly strays: readonly string[];
  /** Files beyond the most that are read. */
  readonly unread: number;
  /** Every file of the commit. */
  readonly files: ReadonlySet<string>;
}

/** Reads the choice files of a commit, wherever in the project they lie. */
export async function readChoices(root: string, commit: string): Promise<Choices> {
  const listed = await askGit(root, 'ls-tree', '-r', '--full-tree', '--name-only', '-z', commit);
  const files = (listed ?? '').split('\0').filter((file) => file !== '');
  const own = files.filter((file) => file.endsWith(GROUP_FILE) || file.endsWith(PICTURE_FILE));
  const texts = new Map<string, string | null>();
  for (let at = 0; at < Math.min(own.length, MOST); at += AT_ONCE) {
    const some = own.slice(at, Math.min(at + AT_ONCE, MOST));
    const read = await Promise.all(some.map((file) => askGit(root, 'cat-file', 'blob', `${commit}:${file}`)));
    some.forEach((file, nth) => texts.set(file, read[nth] ?? null));
  }
  const read = <T>(file: string, as: (json: string) => Read<T>): Read<T> => {
    const text = texts.get(file) ?? null;
    return text === null || text.length > MOST_TEXT ? { value: null, faults: ['The file cannot be read, or it is too long'] } : as(text);
  };
  const groups = own.filter((file) => file.endsWith(GROUP_FILE)).map((file): ChosenGroup => {
    const choice = read(file, readGroup);
    const names = choice.value?.pictures ?? [];
    const pictures = names.map((name) => path.posix.join(path.posix.dirname(file), `${name}${PICTURE_FILE}`));
    return { file, choice, pictures: pictures.map((one) => ({ file: one, choice: own.includes(one) ? read(one, readPicture) : null })) };
  });
  const named = new Set(groups.flatMap(({ pictures }) => pictures.map(({ file }) => file)));
  const system = own.find((file) => SYSTEM_FILE.test(file));
  return {
    system: system === undefined ? null : { file: system, choice: read(system, readSystem) },
    groups,
    strays: own.filter((file) => file.endsWith(PICTURE_FILE) && file !== system && !named.has(file)),
    unread: Math.max(0, own.length - MOST),
    files: new Set(files),
  };
}
