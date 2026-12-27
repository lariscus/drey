/**
 * The places a tool that is not known here may have named: whatever reads like a path in its arguments and its answer.
 * More is taken than was meant; a place that is no file of a vault is closed by no rule and does no harm.
 */

/** Words before a path that may belong to it: folders have spaces in their names. */
const WORDS_BEFORE = 4;
const URL = /\b(?!file:)[a-z][a-z\d+.-]+:\/\/\S+/gi;
/** What ends a path in a sentence, a table or a line of JSON; `:` where a line number or a word follows. */
const BETWEEN = /["'`<>|*?()[\]{},;\r\n\t]|:(?![\\/])/;
const ENDING = /\.[a-z\d]{1,8}$/i;

/** The paths `values` may name, each folder once: files of one folder are judged alike. */
export function pathsIn(...values: readonly unknown[]): readonly string[] {
  const byFolder = new Map<string, string>();
  for (const path of values.flatMap(textsOf).flatMap(pathsOf)) {
    const key = folderKey(path);
    byFolder.set(key, byFolder.get(key) ?? path);
  }
  return [...byFolder.values()];
}

/** Where a path stands for all of its folder: a name with an ending by its folder, any other as it is, for it may be one. */
export const folderKey = (path: string): string => (ENDING.test(path) ? `${path.slice(0, path.lastIndexOf('/') + 1)}*` : path);

/** Every text in a value, also in one that is written as JSON. */
function textsOf(value: unknown): readonly string[] {
  if (typeof value === 'string') {
    const inner = /^\s*[[{]/.test(value) ? parsed(value) : undefined;
    return inner === undefined ? [value] : textsOf(inner);
  }
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(textsOf) : [];
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function pathsOf(text: string): readonly string[] {
  return text.replace(URL, ' ').replace(/file:\/{2,3}/gi, '').split(BETWEEN).flatMap(pathsInPiece).flatMap(plain);
}

function pathsInPiece(piece: string): readonly string[] {
  const words = piece.replace(/\\+/g, '/').split(' ').map((word) => word.replace(/^(\.\/)+/, '')).filter((word) => word !== '');
  return words.flatMap((word, at) => {
    if (!word.includes('/')) {
      return ENDING.test(word) ? [word] : [];
    }
    return Array.from({ length: Math.min(WORDS_BEFORE, at) + 1 }, (_, back) => words.slice(at - back, at + 1).join(' '));
  });
}

/** A path without `.` and `..` and without the full stop of its sentence; none where nothing is left. */
function plain(path: string): readonly string[] {
  const parts: string[] = [];
  for (const part of path.replace(/[.\s]+$/, '').split('/')) {
    if (part === '..') {
      parts.pop();
    } else if (part !== '.' && (part !== '' || parts.length === 0)) {
      parts.push(part);
    }
  }
  const whole = parts.join('/');
  return whole === '' ? [] : [whole];
}
