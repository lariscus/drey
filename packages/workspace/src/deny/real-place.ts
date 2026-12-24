/**
 * Where a file of a folder really lies, every link followed: the one resolving of Drey, the engine and Drey Service.
 * A rule is judged by it, so a junction or a symlink is the folder or file it leads to.
 */
import { realpath } from 'node:fs/promises';
import { relativeWithin } from '../../../../shared/read-deny';

/** An absolute path with every link followed; rejects when nothing is there. */
export type RealPathOf = (absolute: string) => Promise<string>;

/** `target` relative to the real place of `root`; null when it really lies outside. Rejects when nothing is there. */
export async function realWithin(root: string, target: string, realPathOf: RealPathOf = realpath): Promise<string | null> {
  const [base, real] = await Promise.all([realPathOf(root), realPathOf(target)]);
  return relativeWithin(base, real);
}

/** The text was read while the way to the file changed, so it may be of another file than the one that was judged. */
export class PlaceChangedError extends Error {
  readonly code = 'ESTALE';

  constructor() {
    super('the place of the file changed while it was read');
    this.name = 'PlaceChangedError';
  }
}

/** What `read` gives of `absolute`, dropped when the path leads elsewhere afterwards. A file that is not there is `read`'s to tell. */
export async function readInPlace<T>(absolute: string, read: () => Promise<T>, realPathOf: RealPathOf = realpath): Promise<T> {
  const place = (): Promise<string | null> => realPathOf(absolute).catch(() => null);
  const before = await place();
  const result = await read();
  if ((await place()) !== before) {
    throw new PlaceChangedError();
  }
  return result;
}

/** {@link realWithin} of many paths below `root`, which is resolved once; one that does not resolve stands as itself. */
export async function realsWithin(root: string, targets: readonly { readonly rel: string; readonly abs: string }[]): Promise<(string | null)[]> {
  const base = await realpath(root);
  return Promise.all(targets.map(({ rel, abs }) => realpath(abs).then((real) => relativeWithin(base, real), () => rel)));
}
