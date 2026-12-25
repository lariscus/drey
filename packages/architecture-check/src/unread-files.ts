import { isBesideProduct, type ComparedTrees, type TreeFacts } from '../../code-facts/src';

export interface UnreadFiles {
  /** What was compared, without the unread files that lie beside the product. */
  readonly compared: ComparedTrees;
  /** Those files: they are named and decide nothing. */
  readonly beside: readonly string[];
}

/**
 * Takes the unread files that are no product code out of a comparison, such as a build script. A folder the product
 * imports something from holds product code, whatever it is called. While an import leads nobody knows where, each of
 * these files can be the one: then all stay, and nothing is proven.
 */
export function besideProduct({ change, places }: ComparedTrees, { gaps }: Pick<TreeFacts, 'gaps'>): UnreadFiles {
  const targets = gaps.imports.filter(({ computed }) => computed !== true).map(({ to }) => to);
  const folders = new Set(targets.map(topOf).filter((top) => isBesideProduct(`${top}/any.ts`)));
  const isBeside = (file: string): boolean => isBesideProduct(file) && !targets.includes('') && !targets.includes(file) && !folders.has(topOf(file));
  const beside = change.unread.files.filter(isBeside);
  return { beside, compared: { change: { ...change, unread: { ...change.unread, files: change.unread.files.filter((file) => !isBeside(file)) } }, places } };
}

const topOf = (file: string): string => file.split('/')[0] ?? '';
