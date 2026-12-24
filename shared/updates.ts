/**
 * Pure helpers of the in-app update system (milestone 82, ADR-0074):
 * release-version parsing/comparison and the "skip this version" rule.
 * electron-updater decides whether a release is offered; these decide
 * what Drey tells the user about it. No Electron imports — shared by
 * both sides of the IPC boundary and covered by plain unit tests.
 */

/** Where Drey's releases live — also the manual-download fallback. */
export const RELEASES_PAGE_URL = 'https://github.com/lariscus/drey/releases';

const VERSION_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

/** A version as SemVer reads it: its three numbers, and the parts of its pre-release name (none for a stable one). */
export interface ReleaseVersion {
  readonly numbers: readonly [number, number, number];
  readonly prerelease: readonly string[];
}

/**
 * A version as Drey writes it: `0.6.0`, or `0.10.0-dev.20261224.1` for a development state, tolerated with a
 * leading `v`. Anything else (a stray tag name, an empty string) is `null`: callers treat it as "not newer".
 */
export function parseVersion(raw: string): ReleaseVersion | null {
  const match = VERSION_RE.exec(raw.trim());
  if (match === null) {
    return null;
  }
  return { numbers: [Number(match[1]), Number(match[2]), Number(match[3])], prerelease: match[4]?.split('.') ?? [] };
}

/** Whether a version is a pre-release. What is no version counts as one: a Stable user is never offered it. */
export function isPrerelease(version: string): boolean {
  return parseVersion(version)?.prerelease.length !== 0;
}

/**
 * Whether `candidate` is strictly newer than `current`, in the order of SemVer: `0.10.0-dev.2` comes after
 * `0.10.0-dev.1` and before `0.10.0`. Malformed input is never newer: a bad tag must not nag the user.
 */
export function isNewerVersion(current: string, candidate: string): boolean {
  const a = parseVersion(current);
  const b = parseVersion(candidate);
  if (a === null || b === null) {
    return false;
  }
  for (const [i, number] of b.numbers.entries()) {
    if (number !== a.numbers[i]) {
      return number > a.numbers[i]!;
    }
  }
  return comparePrerelease(b.prerelease, a.prerelease) > 0;
}

/** The order of two pre-release names; a version without one comes after all that have one. */
function comparePrerelease(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) {
    return b.length - a.length;
  }
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const order = comparePart(a[i]!, b[i]!);
    if (order !== 0) {
      return order;
    }
  }
  return a.length - b.length;
}

/** Numbers by value and before words, words by their characters. */
function comparePart(a: string, b: string): number {
  const [left, right] = [a, b].map((part) => (/^\d+$/.test(part) ? Number(part) : null));
  if (left != null && right != null) {
    return left - right;
  }
  if (left != null || right != null) {
    return left != null ? -1 : 1;
  }
  return a === b ? 0 : a < b ? -1 : 1;
}

/**
 * Whether the startup prompt stays silent: the user answered "Skip this
 * version" for exactly this version. A later version asks again; a manual
 * check (Settings, Help menu) always reports.
 */
export function isVersionSkipped(available: string, skipped: string | null): boolean {
  return skipped !== null && available === skipped;
}
