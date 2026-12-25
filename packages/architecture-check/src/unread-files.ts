import path from 'node:path';
import { isBesideProduct, type ComparedTrees, type TreeFacts } from '../../code-facts/src';

export interface UnreadFiles {
  /** What was compared, without the unread files that lie beside the product. */
  readonly compared: ComparedTrees;
  /** Those files: they are named and decide nothing. */
  readonly beside: readonly string[];
}

/**
 * Takes the unread files that are no product code out of a comparison, such as a build script. A folder the product
 * imports something from holds product code, whatever it is called. In doubt a file stays, and nothing is proven.
 */
export function besideProduct({ change, places }: ComparedTrees, { gaps }: Pick<TreeFacts, 'gaps'>): UnreadFiles {
  const lost = gaps.imports.map((entry) => entry.split(' > ') as [from: string, name: string]);
  const tops = new Set(lost.filter(([, name]) => name.startsWith('.')).map(([from, name]) => topOf(path.posix.join(path.posix.dirname(from), name))));
  const named = new Set(lost.filter(([, name]) => !name.startsWith('.')).map(([, name]) => stemOf(name)));
  const isBeside = (file: string): boolean => isBesideProduct(file) && !tops.has(topOf(file)) && !named.has(stemOf(file)) && !named.has(path.posix.basename(path.posix.dirname(file)));
  const beside = change.unread.files.filter(isBeside);
  return { beside, compared: { change: { ...change, unread: { ...change.unread, files: change.unread.files.filter((file) => !isBeside(file)) } }, places } };
}

const topOf = (file: string): string => file.split('/')[0] ?? '';
const stemOf = (file: string): string => path.posix.basename(file).replace(/\.\w+$/, '');
