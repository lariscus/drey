import { promises as fsp } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { nameOfVersion, type VersionPart, type VersionReceipt } from '../../shared/own-versions';
import type { SdkVersion } from '../updater/release-lookup';
import { copyPackage, filesOfPackage, readPackage, unpackInto, writeFileList } from '../plugin-host';
import type { PartsToChange, Setup, SetupPlugin } from './setup';
import { isThere, readObject, sha256Of, sumOf, sumOfFiles, type VersionDisk } from './version-files';

export interface KeptPackagesDeps {
  /** Where they are kept, closed to agents. */
  readonly folder: string;
  readonly disk: VersionDisk;
  /** Drey's folder of installed plugins. */
  readonly plugins: string;
  /** The copy of its installer that Windows' setup left (`%LOCALAPPDATA%/drey-updater/installer.exe`). */
  readonly setupCopy: string;
  /** The version a setup program names; null when it names none. */
  readonly versionOf: (program: string) => Promise<string | null>;
}

export interface KeptPackage {
  readonly name: string;
  readonly path: string;
  readonly files: readonly string[];
  /** `sha256OfFiles` of them. */
  readonly sha256: string;
}

/** A file is not what its receipt, or Drey's own note of it, says. */
export class ChangedFileError extends Error {}

/**
 * The installers and packages Drey can put in place without asking the folder of versions again. Everything here was
 * copied first and checked afterwards, and it is checked once more before it is used (`check`).
 */
export class KeptPackages {
  constructor(private readonly deps: KeptPackagesDeps) {}

  installerPath({ file }: NonNullable<Setup['installer']>): string {
    return path.join(this.deps.folder, file);
  }

  pluginPath(id: string, { version }: Pick<SetupPlugin, 'version'>): string {
    return path.join(this.deps.folder, nameOfVersion({ id, version }));
  }

  /** Copies the files of a version out of `folder` and checks the copies. Rejects, and keeps nothing, when one is another file. */
  async takeIn(receipt: VersionReceipt, folder: string, drey: { readonly version: string; readonly sdk: SdkVersion }): Promise<void> {
    for (const part of receipt.parts) {
      await (part.kind === 'program' ? this.takeInstaller(part, folder) : this.takePlugin(part, folder, drey));
    }
  }

  /**
   * The setup with what is kept of it noted. Of the one that runs, the installer and the packages are put aside first; of
   * another one only what was kept before counts. An installer that is nowhere stays out.
   */
  async keep(setup: Setup, { runs } = { runs: true }): Promise<Setup> {
    const plugins: Record<string, SetupPlugin> = {};
    for (const [id, plugin] of Object.entries(setup.plugins)) {
      const to = this.pluginPath(id, plugin);
      if (runs && !(await isThere(to))) {
        await this.asOne(to, (unfinished) => copyPackage(path.join(this.deps.plugins, id), unfinished));
      }
      plugins[id] = { ...plugin, hash: plugin.hash ?? (await this.hashOf(to)) };
    }
    return { ...setup, plugins, installer: await this.keepInstaller(setup, runs) };
  }

  /** The plugin as it is installed now; null when it is not. */
  async installed(id: string): Promise<SetupPlugin | null> {
    const { name, version } = (await readObject(path.join(this.deps.plugins, id, 'plugin.json'))) ?? {};
    return typeof version === 'string' ? { name: String(name), version, hash: null } : null;
  }

  /** The kept packages of these plugins, for a helper that cannot look for their files itself. */
  async contents(setup: Setup, ids: readonly string[]): Promise<readonly KeptPackage[]> {
    return Promise.all(
      ids.map(async (id) => {
        const plugin = setup.plugins[id]!;
        const at = this.pluginPath(id, plugin);
        return { name: `${plugin.name} ${plugin.version}`, path: at, files: (await isThere(at)) ? await filesOfPackage(at) : [], sha256: plugin.hash ?? '' };
      }),
    );
  }

  /** Whether everything of the setup is kept as it was noted; `parts` says of what. Only what was read whole and is another file counts as changed. */
  async check(setup: Setup, parts: PartsToChange): Promise<void> {
    if (parts.installer && (setup.installer === null || !(await this.isInstaller(setup.installer)))) {
      throw new ChangedFileError(`Drey ${setup.drey}`);
    }
    for (const id of parts.plugins) {
      const plugin = setup.plugins[id];
      if (plugin === undefined || plugin.hash === null || (await this.hashOf(this.pluginPath(id, plugin))) !== plugin.hash) {
        throw new ChangedFileError(plugin === undefined ? id : `${plugin.name} ${plugin.version}`);
      }
    }
  }

  /** Removes what none of these setups needs. */
  async clear(needed: readonly Setup[]): Promise<void> {
    const names = new Set(needed.flatMap(({ installer, plugins }) => [...(installer === null ? [] : [installer.file]), ...Object.entries(plugins).map(([id, { version }]) => nameOfVersion({ id, version }))]));
    for (const name of await fsp.readdir(this.deps.folder).catch(() => [])) {
      if (!names.has(name)) {
        await this.deps.disk.remove(path.join(this.deps.folder, name));
      }
    }
  }

  private async takeInstaller(part: VersionPart, folder: string): Promise<void> {
    const to = path.join(this.deps.folder, part.file);
    if (!(await this.isInstaller(part))) {
      await this.deps.disk.copy(path.join(folder, part.file), to);
      if ((await sha256Of(to)) !== part.sha256) {
        await this.deps.disk.remove(to);
        throw new ChangedFileError(`${part.name} ${part.version}`);
      }
    }
  }

  /** The archive is read once: what was checked is what is unpacked. */
  private async takePlugin(part: VersionPart, folder: string, drey: { readonly version: string; readonly sdk: SdkVersion }): Promise<void> {
    const to = this.pluginPath(part.id, part);
    if (await isThere(to)) {
      return;
    }
    const archive = await fsp.readFile(path.join(folder, part.file));
    if (createHash('sha256').update(archive).digest('hex') !== part.sha256) {
      throw new ChangedFileError(`${part.name} ${part.version}`);
    }
    const read = readPackage(archive, part.file, { versions: { sdk: drey.sdk, drey: drey.version }, isBuiltin: () => false });
    if ('problem' in read) {
      throw new Error(read.problem.message);
    }
    if (read.manifest.id !== part.id || read.manifest.version !== part.version) {
      throw new ChangedFileError(`${part.name} ${part.version}`);
    }
    await this.asOne(to, async (unfinished) => {
      if (!(await unpackInto(unfinished, read.entries))) {
        throw new Error(`${part.file} expands beyond the limit`);
      }
      await writeFileList(unfinished, read.entries.map(({ name }) => name));
    });
  }

  private async keepInstaller({ drey, installer }: Setup, runs: boolean): Promise<Setup['installer']> {
    if (installer !== null && (await this.isInstaller(installer))) {
      return installer;
    }
    if (!runs || (await this.deps.versionOf(this.deps.setupCopy).catch(() => null)) !== drey) {
      return null;
    }
    const file = `drey-${drey}-setup.exe`;
    const to = path.join(this.deps.folder, file);
    await this.deps.disk.copy(this.deps.setupCopy, to);
    return { file, sha256: await sha256Of(to) };
  }

  private async isInstaller({ file, sha256 }: NonNullable<Setup['installer']>): Promise<boolean> {
    return (await sumOf(path.join(this.deps.folder, file))) === sha256;
  }

  /** Null when the package is not there. */
  private hashOf(folder: string): Promise<string | null> {
    return sumOfFiles(folder, () => filesOfPackage(folder));
  }

  /** Fills a folder under another name and renames it, so that one with its name is whole. */
  private async asOne(to: string, fill: (unfinished: string) => Promise<void>): Promise<void> {
    const unfinished = `${to}.new`;
    await this.deps.disk.remove(unfinished);
    await fill(unfinished);
    await this.deps.disk.move(unfinished, to);
  }
}
