import { isAbsolute, join, relative, sep } from 'node:path';
import type { MainPluginContext } from '../../../shared/plugin-api';
import { realFolder } from './unsaved-tabs';

/** `file` relative to `folder` with forward slashes, or null when it is not below it. */
function below(folder: string, file: string): string | null {
  const rest = relative(folder, file);
  const outside = rest === '' || isAbsolute(rest) || rest === '..' || rest.startsWith(`..${sep}`);
  return outside ? null : rest.split(sep).join('/');
}

/**
 * Tells the app which files a command rewrote, in every vault that shows them: several vaults can lie in one
 * repository, and one can hold the folder of another.
 */
export class RewriteAnnouncer {
  constructor(private readonly vault: Pick<MainPluginContext['vault'], 'listVaults' | 'announceChanges' | 'announceFileChanges'>) {}

  /** The named files, given relative to `folder`. A vault with none of them hears nothing. */
  async files(folder: string, changed: readonly string[], deleted: readonly string[] = []): Promise<void> {
    const base = await realFolder(folder);
    const vaults = await this.folders();
    // A file of the repository outside every vault can be open as well.
    const outside = (files: readonly string[]): string[] =>
      files.map((file) => join(base, file)).filter((file) => vaults.every(({ path }) => below(path, file) === null));
    const changedPaths = outside(changed);
    const deletedPaths = outside(deleted);
    if (changedPaths.length + deletedPaths.length > 0) {
      this.vault.announceFileChanges({ changedPaths, deletedPaths });
    }
    for (const { id, path } of vaults) {
      const inside = (files: readonly string[]): string[] =>
        files.map((file) => below(path, join(base, file))).filter((file): file is string => file !== null);
      const changedPaths = inside(changed);
      const deletedPaths = inside(deleted);
      if (changedPaths.length + deletedPaths.length > 0) {
        this.vault.announceChanges({ vaultId: id, changedPaths, deletedPaths });
      }
    }
  }

  /** Any file below `folder` may have changed; the window then looks at every open tab, of a file in no vault too. */
  async folder(folder: string): Promise<void> {
    const base = await realFolder(folder);
    for (const { id, path } of await this.folders()) {
      if (relative(base, path) === '' || below(base, path) !== null || below(path, base) !== null) {
        this.vault.announceChanges({ vaultId: id });
      }
    }
  }

  private async folders(): Promise<Array<{ readonly id: string; readonly path: string }>> {
    const vaults = (await this.vault.listVaults()).filter((vault) => vault.exists);
    return Promise.all(vaults.map(async ({ id, path }) => ({ id, path: await realFolder(path) })));
  }
}
