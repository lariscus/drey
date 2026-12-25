/**
 * The owner's own versions of Drey and Crew (ADR-0165): the folder they lie in and the receipt that comes with each.
 * Written by the commands that make a version (`scripts/make-version.mjs`, and Crew's own), read by Drey.
 *
 * - The folder of versions, which the owner chooses, holds only files: `drey-0.10.0-rc.3-setup.exe`, `crew-1.1.0-rc.7.zip`.
 *   Whoever may write there can put anything in it, so nothing in it counts by itself.
 * - The receipt lies in `~/.drey-engine/versions/receipts/<name>.json`, which is closed to agents. It is written last,
 *   never changed and never deleted: the counter of the numbers comes from the receipts.
 *
 * This file imports nothing at runtime: the commands load it as it is, with Node's own type stripping.
 */
export const RECEIPT_FORMAT = 1;

/** Below the home of Drey Service. */
export const VERSIONS_FOLDER = 'versions';
export const RECEIPTS_FOLDER = 'receipts';

/** One program of a version. */
export interface VersionPart {
  /** `drey`, or the id of the plugin. */
  readonly id: string;
  /** `program`: Drey's installer. `plugin`: the package of a plugin. */
  readonly kind: 'program' | 'plugin';
  readonly name: string;
  readonly version: string;
  /** The file's name in the folder of versions, never a path. */
  readonly file: string;
  readonly size: number;
  /** SHA-256 of the file, 64 small hex digits. */
  readonly sha256: string;
  /** The whole id of the commit it was built from. */
  readonly commit: string;
  /** What it brings, in one short sentence; empty when nobody said. */
  readonly changes: string;
  /** The plugin SDK as `major.minor`: the one this Drey has, or the lowest one this plugin needs. */
  readonly sdk: string;
  /** A plugin only: the lowest Drey it needs. */
  readonly drey?: string;
  /** A program only: the stamp of its Drey Service. */
  readonly service?: string;
}

/** What was made together is offered, installed and taken back together: one receipt. */
export interface VersionReceipt {
  readonly format: typeof RECEIPT_FORMAT;
  /** `<id>-<version>` of its first part, also the name of the receipt's file. */
  readonly name: string;
  readonly madeAt: string;
  /** What it was made from: the title of the order, or what the owner called it. */
  readonly title: string;
  /** Such as `T-0412`; null without a ticket. */
  readonly ticket: string | null;
  /** The program first, then the plugins. */
  readonly parts: readonly VersionPart[];
  /** What was checked before the receipt was written, in plain words. */
  readonly checks: readonly string[];
}

const ID = /^[a-z][a-z0-9-]*$/;
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/;
const FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const SHA256 = /^[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const SDK = /^\d+\.\d+$/;
const STAMP = /^[0-9a-f]{16}$/;

type Shape = Readonly<Record<string, unknown>>;

const isShape = (value: unknown): value is Shape => typeof value === 'object' && value !== null && !Array.isArray(value);
const fits = (value: unknown, pattern: RegExp): value is string => typeof value === 'string' && pattern.test(value);
const isText = (value: unknown): value is string => typeof value === 'string';

function isPart(value: unknown): value is VersionPart {
  if (!isShape(value)) {
    return false;
  }
  const { id, kind, name, version, file, size, sha256, commit, changes, sdk, drey, service } = value;
  const known = fits(id, ID) && (kind === 'program' ? id === 'drey' : kind === 'plugin' && id !== 'drey');
  const named = isText(name) && fits(version, VERSION) && isText(changes);
  const whole = fits(file, FILE) && Number.isSafeInteger(size) && fits(sha256, SHA256) && fits(commit, COMMIT);
  return known && named && whole && fits(sdk, SDK) && (drey === undefined || fits(drey, VERSION)) && (service === undefined || fits(service, STAMP));
}

/** The receipt, or null for anything that is none of this format: such a version is not offered. */
export function parseReceipt(value: unknown): VersionReceipt | null {
  if (!isShape(value) || value['format'] !== RECEIPT_FORMAT) {
    return null;
  }
  const { name, madeAt, title, ticket, parts, checks } = value;
  if (!isText(madeAt) || Number.isNaN(Date.parse(madeAt)) || !isText(title) || !(ticket === null || isText(ticket))) {
    return null;
  }
  if (!Array.isArray(checks) || !checks.every(isText) || !Array.isArray(parts) || !parts.every(isPart)) {
    return null;
  }
  const ids = parts.map(({ id }) => id);
  const inOrder = parts.length > 0 && new Set(ids).size === ids.length && !ids.slice(1).includes('drey');
  return inOrder && name === nameOfVersion(parts[0]!) ? (value as unknown as VersionReceipt) : null;
}

export function nameOfVersion({ id, version }: Pick<VersionPart, 'id' | 'version'>): string {
  return `${id}-${version}`;
}

/**
 * The next number of `id`, such as `0.10.0-rc.3`. `version` is the one in its `package.json`; once that is released, the
 * next one is a minor. The counter goes on from the highest receipt of the same line, so no number comes twice.
 */
export function nextNumber(id: string, line: { readonly version: string; readonly released: boolean }, receipts: readonly VersionReceipt[]): string {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(line.version);
  if (match === null) {
    throw new Error(`"${line.version}" is not the version of a release`);
  }
  const base = line.released ? `${match[1]}.${Number(match[2]) + 1}.0` : line.version;
  const made = receipts
    .flatMap(({ parts }) => parts)
    .filter((part) => part.id === id && part.version.startsWith(`${base}-rc.`))
    .map(({ version }) => Number(version.slice(`${base}-rc.`.length)));
  return `${base}-rc.${Math.max(0, ...made.filter(Number.isInteger)) + 1}`;
}
