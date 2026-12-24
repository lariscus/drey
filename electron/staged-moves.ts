import * as crypto from 'node:crypto';
import * as path from 'node:path';
import { ToldOnce } from './told-once';

/**
 * The names an entry has while it is moved in two steps: hidden beside its place on the way to another vault, and a
 * passing one when only the case of its name changes. A move that broke off (a crash, a file somebody holds) leaves the
 * entry under that name; the next listing of the vault finds it there and gives it its name back.
 */
const STAGED = /^(?:\.(.+)\.moving|(.+)\.case-rename)-[0-9a-f]{8}$/;

const tail = (): string => crypto.randomBytes(4).toString('hex');

export const movingNameOf = (from: string): string => path.join(path.dirname(from), `.${path.basename(from)}.moving-${tail()}`);

export const caseStagingOf = (from: string): string => `${from}.case-rename-${tail()}`;

/** The place a staged entry came from; null for any other entry. */
export function originOfStaged(staged: string): string | null {
  const found = STAGED.exec(path.basename(staged));
  const name = found?.[1] ?? found?.[2];
  return name === undefined ? null : path.join(path.dirname(staged), name);
}

const running = new Set<string>();

/** Runs a move through `staged`; until it ended, a listing leaves the entry alone. */
export async function whileStaged<T>(staged: string, move: () => Promise<T>): Promise<T> {
  const key = staged.toLowerCase();
  running.add(key);
  try {
    return await move();
  } finally {
    running.delete(key);
  }
}

/** Whether a name is one of the two kinds; all a listing asks of most entries. */
export const isStagedName = (name: string): boolean => STAGED.test(name);

/** Whether `entry` was left behind by a move that is over. */
export const isLeftBehind = (entry: string): boolean => originOfStaged(entry) !== null && !running.has(entry.toLowerCase());

/** An entry a broken-off move left behind, absolute paths. */
export interface BrokenMove {
  readonly staged: string;
  readonly origin: string;
  /** Why it does not have its name back; null when it has. */
  readonly kept: string | null;
}

export const brokenMoves = new ToldOnce<BrokenMove>(({ staged, kept }) => `${staged}\0${String(kept === null)}`);
