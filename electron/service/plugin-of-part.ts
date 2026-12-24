import * as path from 'node:path';
import { liesBelow, realPathOf } from '../../packages/drey-service/src/real-path';

/** Whose part a file of the service is, as this Drey sees it. */
export type PluginOfPart =
  | { readonly kind: 'off'; readonly id: string; readonly name: string }
  /** It lay in a plugin folder of this Drey, and no plugin is there any more. */
  | { readonly kind: 'removed' }
  | { readonly kind: 'on' }
  /** It comes from no plugin folder of this Drey: another Drey brought it. */
  | { readonly kind: 'foreign' };

export interface KnownPlugins {
  /** The folders this Drey takes its plugins from. */
  readonly roots: readonly string[];
  /** Null for a plugin that is not there. */
  readonly plugin: (id: string) => { readonly name: string; readonly off: boolean } | null;
  /** A plugin could not be read: one that is not known is not a removed one then. */
  readonly unread: boolean;
}

/** A plugin lies in a folder of its id below one of the roots, so the path of a part names it. */
export function pluginOfPart(entry: string, { roots, plugin, unread }: KnownPlugins): PluginOfPart {
  const folder = roots.map((root) => folderBelow(entry, root)).find((name) => name !== null);
  if (folder === undefined) {
    return { kind: 'foreign' };
  }
  const known = plugin(folder);
  if (known === null) {
    return unread ? { kind: 'on' } : { kind: 'removed' };
  }
  return known.off ? { kind: 'off', id: folder, name: known.name } : { kind: 'on' };
}

/** The first folder on the way from `root` to `entry`; a file that is gone has no real path, so the path as given counts too. */
function folderBelow(entry: string, root: string): string | null {
  const [file, base] = [path.resolve(entry), path.resolve(root)];
  const pair = liesBelow(file, base) ? ([file, base] as const) : ([realPathOf(entry), realPathOf(root)] as const);
  return liesBelow(...pair) ? path.relative(pair[1], pair[0]).split(path.sep)[0]! : null;
}
