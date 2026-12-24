/**
 * The folders that hold text from others: `foreign:` of a workspace file, beside `pia:` and `deny:`. A mark sits on a
 * source of the workspace (`main` is the main folder) or on a folder inside one (`<source>/<folder>`), and holds for
 * everything below. It closes nothing: a conversation that read there asks the owner before it changes the vault
 * (ADR-0152), so a folder may be *Private* and hold text from others at the same time.
 *
 * In memory a mark is a rule of the shape `pia:` has, `local` for "marked" and nothing else, so that a mark finds its
 * folder, follows it and holds through every source by the same code (`pia-places.ts`).
 */
import { definitionUnreadable, foldersUnreadable } from './definition-problems';
import { PIA_ACCESS_INITIAL, compactPiaAccess, piaFolderPath, type PiaAccess } from './pia-access';

/** The state a marked folder has in {@link marksOf}. */
export const FOREIGN_MARK = 'local';

/** Every folder of the workspace counts as marked: what `foreign:` says cannot be read. */
export const ALL_FOREIGN: PiaAccess = { default: FOREIGN_MARK };

/** One written entry as a key: a source's name, or `<source>/<folder>`; null when it names neither. */
function keyOf(entry: unknown): string | null {
  if (typeof entry !== 'string') {
    return null;
  }
  const at = entry.indexOf('/');
  const source = (at < 0 ? entry : entry.slice(0, at)).trim();
  const written = at < 0 ? '' : entry.slice(at + 1).trim();
  const folder = piaFolderPath(written);
  if (source === '' || (written !== '' && folder === '')) {
    return null;
  }
  return folder === '' ? source : `${source}/${folder}`;
}

/** The marks as rules: `local` on every marked source and folder. */
export function marksOf(keys: readonly string[] | undefined): PiaAccess {
  const marked = (inFolder: boolean): Record<string, 'local'> =>
    Object.fromEntries((keys ?? []).filter((key) => key.includes('/') === inFolder).map((key) => [key, FOREIGN_MARK]));
  return compactPiaAccess({ default: PIA_ACCESS_INITIAL.default, sources: marked(false), folders: marked(true) });
}

/** The marks as the keys the file holds, sorted. */
export function foreignKeysOf(marks: PiaAccess): readonly string[] {
  const rules = { ...marks.sources, ...marks.folders };
  return Object.keys(rules).filter((key) => rules[key] === FOREIGN_MARK).sort((a, b) => a.localeCompare(b));
}

/** `foreign:` as a definition holds it: a list of keys, or one key as text. What does not read is a sentence in `problems`. */
export function readForeign(value: unknown, problems: string[]): { foreign?: readonly string[] } {
  if (value === undefined || value === null) {
    return {};
  }
  if (typeof value !== 'string' && !Array.isArray(value)) {
    problems.push('"foreign" is not a list of folders; the whole workspace counts as text from others until it is fixed.');
    return {};
  }
  const keys = new Set<string>();
  for (const entry of typeof value === 'string' ? [value] : (value as unknown[])) {
    const key = keyOf(entry);
    if (key === null) {
      problems.push(`"foreign: ${String(entry)}" names no source and no folder inside one; the whole workspace counts as text from others until it is fixed.`);
    } else {
      keys.add(key);
    }
  }
  return keys.size === 0 ? {} : { foreign: [...keys].sort((a, b) => a.localeCompare(b)) };
}

/** Whether the marks of a definition could not be read whole: then every folder of the workspace counts as marked. */
export const foreignUnreadable = (problems: readonly string[]): boolean =>
  definitionUnreadable(problems) || foldersUnreadable(problems) || problems.some((problem) => problem.startsWith('"foreign'));

/** One change of the marks, as a surface asks for it: `key` as the file holds it. */
export interface ForeignChange {
  readonly key: string;
  readonly on: boolean;
}

/** `keys` with one change; the same list when the change names no folder. */
export function applyForeignChange(keys: readonly string[] | undefined, change: ForeignChange): readonly string[] {
  const key = keyOf(change.key);
  if (key === null) {
    return keys ?? [];
  }
  const others = (keys ?? []).filter((one) => one.toLowerCase() !== key.toLowerCase());
  return change.on ? [...others, key].sort((a, b) => a.localeCompare(b)) : others;
}
