/**
 * The places a text may name where nobody says which files it holds: whatever in it reads like a path.
 * More is taken than was meant; what is no file of a vault closes nothing.
 */
import { attachmentPath, isAbsoluteNotePath } from '../conversation';
import { cleanPath } from './paths';

/** A vault as a path can lie in it; `path`: its folder on the disk. */
export interface NamedVault {
  readonly id: string;
  readonly path?: string;
}

/** Words before a path that may belong to it: folders have spaces in their names. */
const WORDS_BEFORE = 4;
const URL = /\b(?!file:)[a-z][a-z\d+.-]+:\/\/\S+/gi;
/** What ends a path in a sentence, a table or a line of JSON; `:` where a line number or a word follows. */
const BETWEEN = /["'`<>|*?()[\]{},;\r\n\t]|:(?![\\/])/;
/** A name with an ending is a file's. */
export const ENDING = /\.[a-z\d]{1,8}$/i;

/** The paths `values` may name, each once. */
export const pathsIn = (...values: readonly unknown[]): readonly string[] => [...new Set(values.flatMap(textsOf).flatMap(pathsOf))];

/** Where a path that names no vault may lie: under its folder on the disk, or in any of them. What cannot be the path of a file was none. */
export function placesNamed(path: string, vaults: readonly NamedVault[]): readonly { readonly path: string; readonly vaultId: string }[] {
  if (isAbsoluteNotePath(path)) {
    return placesOnDisk(path, vaults);
  }
  const relative = attachmentPath(cleanPath(path));
  return relative === null ? [] : vaults.map(({ id }) => ({ path: relative, vaultId: id }));
}

/** Where a path of the disk lies in the vaults, whose folders may lie in each other. */
function placesOnDisk(path: string, vaults: readonly NamedVault[]): readonly { readonly path: string; readonly vaultId: string }[] {
  const slashes = (one: string): string => one.replace(/\\/g, '/').replace(/\/+$/, '');
  return vaults.flatMap(({ id, path: root }) =>
    root !== undefined && slashes(path).toLowerCase().startsWith(`${slashes(root).toLowerCase()}/`) ? [{ path: slashes(path).slice(slashes(root).length + 1), vaultId: id }] : [],
  );
}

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
      return ENDING.test(word.replace(/\.+$/, '')) ? [word] : []; // the full stop of its sentence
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
