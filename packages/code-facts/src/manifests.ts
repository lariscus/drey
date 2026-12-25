import { isPackageFile } from './tree-files';

/** A `package.json` as it is read: nothing in it is certain. */
export interface Manifest {
  readonly name?: unknown;
  readonly exports?: unknown;
  readonly main?: unknown;
  readonly module?: unknown;
  readonly types?: unknown;
  readonly [kind: string]: unknown;
}

/** The manifests of a tree by their paths; one that is no JSON is none. */
export function manifests(files: ReadonlyMap<string, string>): [string, Manifest][] {
  return [...files].filter(([file]) => isPackageFile(file)).flatMap(([file, text]): [string, Manifest][] => {
    try {
      const read: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
      return typeof read === 'object' && read !== null ? [[file, read as Manifest]] : [];
    } catch {
      return [];
    }
  });
}
