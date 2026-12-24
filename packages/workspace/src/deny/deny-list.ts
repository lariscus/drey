/**
 * One workspace's deny list (req-676): the built-in patterns, always, plus what the
 * workspace's `deny:` adds. The built-in part is checked first and is not built from the workspace's
 * entries, so no entry can remove, empty or override it; an entry that does not read as a pattern is
 * left out and reported in {@link DenyList.problems}. Every reader of repository files — the
 * Assistant's repository tools today, errands and goldfish sessions when they exist — asks this one
 * list.
 */
import { commentedPathOf } from '../../../../shared/review/sidecar-path';
import { BUILT_IN_CREDENTIAL_FOLDERS, BUILT_IN_DENIED_FOLDERS, BUILT_IN_DENIED_SECRET_NAMES, BUILT_IN_DENIED_SECRETS, SOURCE_CODE_EXTENSIONS } from './built-in-deny';
import { DENY_PATTERNS_MAX, readDenyPattern } from './deny-pattern';
import { compileGlob, type SegmentMatcher } from './glob-match';
import { denySegments } from './path-segments';

/** Why a path is denied: a built-in folder, a built-in secret, or the workspace's own list. */
export type DenyKind = 'folder' | 'secret' | 'workspace';

/** One matcher over every accepted pattern of a group. */
function compiled(patterns: readonly string[]): SegmentMatcher {
  const matchers = patterns.map(compileGlob);
  return (segments) => matchers.some((matches) => matches(segments));
}

const FOLDERS = compiled(BUILT_IN_DENIED_FOLDERS);
const CREDENTIAL_FOLDERS = compiled(BUILT_IN_CREDENTIAL_FOLDERS);
const SECRETS = compiled(BUILT_IN_DENIED_SECRETS);
const SECRET_NAMES = compiled(BUILT_IN_DENIED_SECRET_NAMES);

/** D-303: a file name that holds secrets unless it is source code (`credentials.md`, not `credentials.ts`). */
function secretName(name: string): boolean {
  const dot = name.lastIndexOf('.');
  return SECRET_NAMES([name]) && !(dot > 0 && SOURCE_CODE_EXTENSIONS.has(name.slice(dot + 1)));
}

/**
 * One workspace's `deny:` as it reaches a folder that workspace holds under another root (both slash-separated):
 * `at` = where the judged folder lies in the one the list is written for, `within` = where that one lies in the judged folder.
 */
export interface PlacedDeny {
  readonly deny: readonly unknown[];
  readonly at?: string;
  readonly within?: string;
}

/** The list's matcher over paths of the judged folder. */
function placed({ deny, at, within }: PlacedDeny): SegmentMatcher {
  const own = compiled(new DenyList(deny).added);
  const [before, below] = [denySegments(at ?? ''), denySegments(within ?? '')];
  return (segments) => {
    const inside = below.every((part, i) => part === segments[i]);
    return inside && segments.length > below.length && own([...before, ...segments.slice(below.length)]);
  };
}

export class DenyList {
  /** The workspace's entries that are in force, in their plain form. */
  readonly added: readonly string[];
  /** What was wrong with the workspace's entries, one sentence each (none name a denied file). */
  readonly problems: readonly string[];
  private readonly workspace: SegmentMatcher;

  /** `extra` is the workspace's `deny:` list as read; anything that is not a pattern is refused here again. `more`: the lists other workspaces hold over this folder. */
  constructor(extra: readonly unknown[] = [], more: readonly PlacedDeny[] = []) {
    const added: string[] = [];
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const entry of extra) {
      const reading = readDenyPattern(entry);
      if (!reading.ok) {
        problems.push(reading.problem);
      } else if (!seen.has(reading.pattern.toLowerCase())) {
        seen.add(reading.pattern.toLowerCase());
        added.push(reading.pattern);
      }
    }
    if (added.length > DENY_PATTERNS_MAX) {
      problems.push(`"deny" lists ${added.length} patterns; only the first ${DENY_PATTERNS_MAX} are used.`);
      added.length = DENY_PATTERNS_MAX;
    }
    this.added = added;
    this.problems = problems;
    const others = more.map(placed);
    const own = compiled(added);
    this.workspace = (segments) => own(segments) || others.some((matches) => matches(segments));
  }

  /**
   * Why the repository-relative `path` is never read, or null when no pattern denies it. The comments of a file quote
   * its text, so a comment file is judged by its own name and by the file it belongs to.
   */
  kindOf(path: string): DenyKind | null {
    return this.ownKindOf(path, FOLDERS) ?? this.ownKindOf(commentedPathOf(path), FOLDERS);
  }

  /**
   * D-321: why `path` is closed to a crew run, or null — a credential folder (`folder`), a secret file or the
   * workspace's own list; git's internals and installed dependencies stay open to a run, which works with them.
   */
  runKindOf(path: string): DenyKind | null {
    return this.ownKindOf(path, CREDENTIAL_FOLDERS) ?? this.ownKindOf(commentedPathOf(path), CREDENTIAL_FOLDERS);
  }

  private ownKindOf(path: string, folders: SegmentMatcher): DenyKind | null {
    const segments = denySegments(path);
    if (segments.length === 0) {
      return null;
    }
    if (folders(segments)) {
      return 'folder';
    }
    if (SECRETS(segments) || secretName(segments[segments.length - 1]!)) {
      return 'secret';
    }
    return this.workspace(segments) ? 'workspace' : null;
  }

}
