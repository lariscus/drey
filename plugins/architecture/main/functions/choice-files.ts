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
  /** Git did not give all of it: what is missing here can be there. */
  readonly isUnknown?: true;
  /** Every file of the commit. */
  readonly files: ReadonlySet<string>;
  /** Pages that are too long to be read. */
  readonly tooLong?: readonly string[];
  /** The text of each page a picture names. */
  readonly pages: ReadonlyMap<string, string>;
}

/** The page of a picture from the root of the project; null when the commit has none there. */
export function pageOf({ files }: Pick<Choices, 'files'>, file: string, page: string): string | null {
  const found = path.posix.join(path.posix.dirname(file), page);
  return files.has(found) ? found : null;
}

/** The texts of some files of a commit; null for one git has no answer for. */
async function textsOf(root: string, commit: string, files: readonly string[]): Promise<ReadonlyMap<string, string | null>> {
  const texts = new Map<string, string | null>();
  for (let at = 0; at < files.length; at += AT_ONCE) {
    const some = files.slice(at, at + AT_ONCE);
    const read = await Promise.all(some.map((file) => askGit(root, 'cat-file', 'blob', `${commit}:${file}`).catch(() => null)));
    some.forEach((file, nth) => texts.set(file, read[nth] ?? null));
  }
  return texts;
}

/** Reads the choice files of a commit, wherever in the project they lie. */
export async function readChoices(root: string, commit: string): Promise<Choices> {
  const listed = await askGit(root, 'ls-tree', '-r', '--full-tree', '--name-only', '-z', commit).catch(() => null);
  const files = (listed ?? '').split('\0').filter((file) => file !== '');
  const own = files.filter((file) => file.endsWith(GROUP_FILE) || file.endsWith(PICTURE_FILE));
  const texts = await textsOf(root, commit, own.slice(0, MOST));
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
  const all = new Set(files);
  const pages = groups.flatMap(({ pictures }) => pictures.flatMap(({ file, choice }) => (choice?.value ? (pageOf({ files: all }, file, choice.value.page) ?? []) : [])));
  const pageTexts = await textsOf(root, commit, [...new Set(pages)]);
  const system = own.find((file) => SYSTEM_FILE.test(file));
  const isUnknown = listed === null || [...texts.values(), ...pageTexts.values()].includes(null);
  return {
    ...(isUnknown ? { isUnknown } : {}),
    system: system === undefined ? null : { file: system, choice: read(system, readSystem) },
    groups,
    strays: own.filter((file) => file.endsWith(PICTURE_FILE) && file !== system && !named.has(file)),
    unread: Math.max(0, own.length - MOST),
    files: all,
    ...readable(pageTexts),
  };
}

/** The pages that can be shown, and those that are too long for it. */
export function readable(texts: ReadonlyMap<string, string | null>): Pick<Choices, 'pages' | 'tooLong'> {
  const tooLong = [...texts].flatMap(([file, text]) => (text !== null && text.length > MOST_TEXT ? [file] : []));
  return { tooLong, pages: new Map([...texts].map(([file, text]) => [file, text === null || tooLong.includes(file) ? '' : text])) };
}
