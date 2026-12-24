/**
 * The syntax of a deny pattern (req-676): what the repository tools never read, written
 * like a `.gitignore` line, read case-insensitively over repository-relative paths with either
 * separator. The built-in list (`built-in-deny.ts`) and a workspace's `deny:` entries share it.
 *
 * - `*` any run of characters inside one name, `?` one character, `**` any number of folders.
 * - `{a,b}` one of the listed literal alternatives (no nesting, no wildcards inside).
 * - Without a `/` inside, a pattern matches a file or folder name at any depth; a folder that matches
 *   is denied with everything below it. A trailing `/` is allowed and changes nothing.
 * - With a `/` inside (or a leading one), it matches from the repository root, and everything below.
 *
 * A workspace only adds: there is no `!` re-include, and a pattern that cannot be read is refused
 * whole — reported, never half-applied. How a pattern matches: `glob-match.ts`.
 */
import { definitionUnreadable } from '../definition-problems';
import { expandBraces } from './glob-match';

/** Characters of one pattern, at most. */
export const DENY_PATTERN_MAX_LENGTH = 200;

/** Entries of a workspace's `deny:` list that are read, at most. */
export const DENY_PATTERNS_MAX = 100;

/** Wildcards (`*`, `**`, `?`) of one pattern, at most — keeps the match linear enough. */
const MAX_WILDCARDS = 4;

/** Alternatives of one `{…}` group, at most. */
const MAX_ALTERNATIVES = 24;

/** Names the `{…}` groups of one pattern may spell out, at most. */
const MAX_FORMS = 256;

/** A pattern as read, or why it is refused (one sentence for the definition's problems). */
export type DenyPatternReading = { readonly ok: true; readonly pattern: string } | { readonly ok: false; readonly problem: string };

const refuse = (shown: string, why: string): DenyPatternReading => ({ ok: false, problem: `"deny: ${shown}" is not used: ${why}.` });

/**
 * D-321: whether a definition's `deny:` could not be read whole — an entry was left out, the list had another shape,
 * it was cut at {@link DENY_PATTERNS_MAX}, or the file or its header could not be read. A crew run of such a workspace does not start: the list it would
 * hold is not the owner's.
 */
export function denyUnreadable(problems: readonly string[]): boolean {
  return definitionUnreadable(problems) || problems.some((problem) => problem.startsWith('"deny') || problem.startsWith('A "deny"'));
}

/** Checks one written pattern and returns it in its plain form (trimmed, forward slashes). */
export function readDenyPattern(raw: unknown): DenyPatternReading {
  if (typeof raw !== 'string') {
    return { ok: false, problem: 'A "deny" entry is not text; each entry is one pattern.' };
  }
  const pattern = raw.trim().replace(/\\/g, '/');
  const shown = pattern.length > 60 ? `${pattern.slice(0, 60)}…` : pattern;
  if (pattern === '') {
    return { ok: false, problem: 'A "deny" entry is empty.' };
  }
  const problem = textProblem(pattern) ?? bodyProblem(pattern.replace(/^\//, '').replace(/\/$/, ''));
  return problem === null ? { ok: true, pattern } : refuse(shown, problem);
}

/** Why the pattern's text as a whole cannot be read, or null. */
function textProblem(pattern: string): string | null {
  if (pattern.length > DENY_PATTERN_MAX_LENGTH) {
    return `it is longer than ${DENY_PATTERN_MAX_LENGTH} characters`;
  }
  if (/[\u0000-\u001f\u007f]/.test(pattern)) {
    return 'it holds a control character';
  }
  if (pattern.startsWith('!')) {
    return 'a workspace can only add to the deny list, never take a path off it';
  }
  if (/^([a-zA-Z]:|~|\/\/)/.test(pattern)) {
    return 'it is not relative to the repository root';
  }
  return /[[\]]/.test(pattern) ? 'character classes ([…]) are not supported' : null;
}

/** Why the pattern's folders, groups or wildcards cannot be read, or null. `body` has no leading or trailing `/`. */
function bodyProblem(body: string): string | null {
  if (body === '' || body.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return 'it has an empty, "." or ".." folder';
  }
  if ((body.match(/\*+|\?/g) ?? []).length > MAX_WILDCARDS) {
    return `it has more than ${MAX_WILDCARDS} wildcards`;
  }
  const braces = braceProblem(body);
  if (braces !== null) {
    return braces;
  }
  const forms = body.split('/').reduce((sum, segment) => sum + expandBraces(segment).length, 0);
  return forms > MAX_FORMS ? `its {…} groups spell more than ${MAX_FORMS} names` : null;
}

/** Why the `{…}` groups of a pattern cannot be read, or null. */
function braceProblem(body: string): string | null {
  let open = -1;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '{') {
      if (open >= 0) {
        return 'a {…} group is nested';
      }
      open = i;
    } else if (ch === '}') {
      if (open < 0) {
        return 'a "}" has no "{"';
      }
      const alternatives = body.slice(open + 1, i).split(',');
      if (alternatives.length < 2 || alternatives.length > MAX_ALTERNATIVES) {
        return `a {…} group needs 2 to ${MAX_ALTERNATIVES} alternatives`;
      }
      if (alternatives.some((alternative) => /[*?/]/.test(alternative))) {
        return 'a {…} alternative holds a wildcard or a "/"';
      }
      open = -1;
    }
  }
  return open >= 0 ? 'a "{" is not closed' : null;
}
