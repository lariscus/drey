/** The plugins of the development folder (`DREY_EXTRA_PLUGIN_DIR`) that this start loaded in place of the ones Drey ships. */
import { ToldOnce } from './told-once';

export interface DevelopmentStandIns {
  readonly folder: string;
  /** The names of the replaced plugins. */
  readonly names: readonly string[];
}

/** What to tell about `folder`, or null when nothing of it replaces a shipped plugin. */
export function standInsOf(
  folder: string | null,
  found: readonly { readonly manifest: { readonly name: string }; readonly replacesBuiltin: boolean }[],
): DevelopmentStandIns | null {
  const names = found.filter((plugin) => plugin.replacesBuiltin).map((plugin) => plugin.manifest.name);
  return folder === null || names.length === 0 ? null : { folder, names };
}

export const developmentStandIns = new ToldOnce<DevelopmentStandIns>(({ folder }) => folder);
