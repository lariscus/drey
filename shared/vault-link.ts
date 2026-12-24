import { normalizeRelative } from './asset-refs';

/**
 * What a Markdown link `[words](target)` opens: one rule for the click in
 * the editor and for the rename that keeps links (ADR-0059). The target is
 * a path from the note's own folder; `#heading` and `?query` do not belong
 * to the path; `.md` may be left out.
 */

/** The path part of a link target, or null when it leads outside the vault (an address, an anchor). */
export function linkPathPart(rawTarget: string): string | null {
  const target = rawTarget.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//')) {
    return null;
  }
  const path = target.replace(/[#?][\s\S]*$/, '');
  return path === '' ? null : path;
}

function decoded(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The place in the file a link names after its `#`: a heading, or `page=3` of a PDF; null without one. */
export function linkAnchor(rawTarget: string): string | null {
  const at = rawTarget.indexOf('#');
  const anchor = at === -1 ? '' : decoded(rawTarget.slice(at + 1).trim());
  return anchor === '' ? null : anchor;
}

function parentDir(path: string): string {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
}

/** The vault paths a link may mean, best first; empty when it leads outside the vault. */
export function vaultLinkCandidates(docPath: string | null, rawTarget: string): string[] {
  const part = linkPathPart(rawTarget);
  if (part === null) {
    return [];
  }
  const dir = docPath === null ? '' : parentDir(docPath);
  const path = normalizeRelative(dir === '' ? decoded(part) : `${dir}/${decoded(part)}`);
  if (path === null || path === '') {
    return [];
  }
  return /\.[^/]+$/.test(path) ? [path, `${path}.md`] : [`${path}.md`, path];
}

/** The file a link opens: `find` answers a path's real spelling, or null when the vault has no such file. */
export function resolveVaultLink(
  docPath: string | null,
  rawTarget: string,
  find: (path: string) => string | null,
): string | null {
  for (const candidate of vaultLinkCandidates(docPath, rawTarget)) {
    const hit = find(candidate);
    if (hit !== null) {
      return hit;
    }
  }
  return null;
}

/**
 * A path as a link target that reads back as exactly this path: `%`, `#` and
 * `?` are escaped, outside `<...>` spaces and parentheses too. Every `%`: one
 * alone makes the whole target unreadable once anything else is escaped. And
 * `^`, `~`, `$` and backticks, which pair up with one in the link's words.
 */
const ESCAPED: Readonly<Record<string, string>> = {
  '%': '%25',
  '#': '%23',
  '?': '%3F',
  '<': '%3C',
  '>': '%3E',
  '^': '%5E',
  '~': '%7E',
  $: '%24',
  '`': '%60',
};

export function encodeLinkPath(path: string, inBrackets: boolean): string {
  const safe = path.replace(/[%#?<>^~$`]/g, (char) => ESCAPED[char]);
  return inBrackets ? safe : safe.replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
}
