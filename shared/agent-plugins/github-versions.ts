/** Which tag of a repository is the newest version, and what counts as newer than the one he agreed to. Pure. */

export interface GithubTag {
  readonly name: string;
  readonly commit: string;
}

/** What is followed where a repository has no version tags: its default branch. */
export const HEAD = 'HEAD';

const VERSION = /^(v?)(\d+(?:\.\d+){0,3})$/;

interface Version {
  readonly prefix: string;
  readonly parts: readonly number[];
}

function parse(ref: string): Version | null {
  const match = VERSION.exec(ref);
  return match === null ? null : { prefix: match[1]!, parts: match[2]!.split('.').map(Number) };
}

function compare(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) {
      return diff;
    }
  }
  return 0;
}

function highest(tags: readonly GithubTag[], fits: (version: Version) => boolean): GithubTag | null {
  const versions = tags.flatMap((tag) => {
    const version = parse(tag.name);
    return version !== null && fits(version) ? [{ tag, version }] : [];
  });
  return versions.sort((a, b) => compare(b.version.parts, a.version.parts))[0]?.tag ?? null;
}

/** The tag of the highest version (`v1.10` over `v1.9`), else the default branch. */
export const newestRef = (tags: readonly GithubTag[]): string => highest(tags, () => true)?.name ?? HEAD;

/** Whether a ref reads as a version: its news are higher tags, those of any other are new commits. */
export const isVersion = (ref: string): boolean => parse(ref) !== null;

/** The tag above `ref` that is written the same way (`v1.5` over `v1.4`, never `1.5`), or `ref` itself once it stands for another commit; null: there is nothing newer. */
export function newerRef({ ref, commit }: { readonly ref: string; readonly commit: string }, tags: readonly GithubTag[]): string | null {
  const now = parse(ref);
  const above = now === null ? null : highest(tags, ({ prefix, parts }) => prefix === now.prefix && compare(parts, now.parts) > 0);
  const moved = tags.some((tag) => tag.name === ref && tag.commit !== commit);
  return above?.name ?? (moved ? ref : null);
}

/** What the list calls it: the version, else the beginning of the commit. */
export const versionOf = ({ ref, commit }: { readonly ref: string; readonly commit: string }): string => (isVersion(ref) ? ref : commit.slice(0, 7));
