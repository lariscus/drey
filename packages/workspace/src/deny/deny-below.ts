import { expandBraces, nameMatches } from './glob-match';
import { denySegments } from './path-segments';

const EVERYTHING = '/**';

const matches = (glob: string, name: string): boolean => expandBraces(glob.toLowerCase().replace(/\*+/g, '*')).some((form) => nameMatches(form, name));

/** What is left of the pattern's folders once `inside` is walked; each result is a pattern's folders, none = it leads elsewhere. */
function rest(folders: readonly string[], inside: readonly string[]): string[][] {
  if (inside.length === 0) {
    return [folders.length === 0 ? ['**'] : [...folders]];
  }
  const [first, ...below] = folders;
  if (first === undefined) {
    return [['**']]; // the pattern names a folder around this one, and denies all that is in it
  }
  if (first === '**') {
    return [...rest(below, inside), ...rest(folders, inside.slice(1))];
  }
  return matches(first, inside[0]!) ? rest(below, inside.slice(1)) : [];
}

/**
 * A deny pattern written for a folder, as the patterns that say the same from the folder `at` inside it: a checkout of
 * a repository has only its own root, and the list may be written for a folder around the repository. None when the
 * pattern reaches nothing in there. `pattern` is one `readDenyPattern` accepted.
 */
export function denyBelow(pattern: string, at: string): readonly string[] {
  const inside = denySegments(at);
  const body = pattern.replace(/^\//, '').replace(/\/$/, '');
  if (inside.length === 0) {
    return [pattern];
  }
  if (!pattern.startsWith('/') && !body.includes('/')) {
    return body === '**' || inside.some((name) => matches(body, name)) ? [EVERYTHING] : [pattern];
  }
  return [...new Set(rest(body.split('/'), inside).map((folders) => `/${folders.join('/')}`))];
}
