import * as path from 'node:path';
import { entriesOf, isThere, readObject, UnreadableError, type VersionDisk } from './version-files';

/** The settings that belong to a version are not kept any more. */
export class LostSettingsError extends Error {}

/** The list of what a copy holds; written last, so a folder that has it is whole. */
const LIST = 'copy.json';

export interface SettingsPlaces {
  /** Drey's user data. */
  readonly userData: string;
  /** The home of Drey Service. */
  readonly serviceHome: string;
}

export interface CopyList {
  readonly files: readonly string[];
  /** The plugins that were installed then. */
  readonly installed: readonly string[];
}

const DREY = 'drey/app-config.json';
const SERVICE = 'service/config.json';
const pluginFile = (id: string): string => `plugins/${id}/config.json`;

/**
 * The settings of Drey, of its plugins and of Drey Service: what goes back with a version. They are copied as the files
 * are, so a key that is sealed on the disk stays sealed in the copy. Everything else a plugin or the owner wrote is no
 * part of it.
 */
export class SettingsCopy {
  constructor(
    private readonly places: SettingsPlaces,
    private readonly disk: VersionDisk,
  ) {}

  /** Copies the settings as they are now into `folder`, in place of what it held. Until the new copy is whole the old one stays. */
  async take(folder: string): Promise<void> {
    const unfinished = `${folder}.new`;
    await this.disk.remove(unfinished);
    const files: string[] = [];
    for (const name of [DREY, SERVICE, ...(await this.pluginIds()).map(pluginFile)]) {
      if (await isThere(this.placeOf(name))) {
        await this.disk.copy(this.placeOf(name), path.join(unfinished, name));
        files.push(name);
      }
    }
    await this.disk.write(path.join(unfinished, LIST), JSON.stringify({ files, installed: await this.installed() } satisfies CopyList));
    await this.disk.remove(folder);
    await this.disk.move(unfinished, folder);
  }

  /** What a copy holds; null when there is no whole one. */
  async list(folder: string): Promise<CopyList | null> {
    const list = await readObject(path.join(folder, LIST));
    if (list === null) {
      return null;
    }
    const { files, installed } = list;
    if (!Array.isArray(files) || !Array.isArray(installed)) {
      throw new UnreadableError(path.join(folder, LIST), 'it holds something else');
    }
    return { files: files.map(String), installed: installed.map(String) };
  }

  /**
   * Puts the settings of Drey and the plugins back. Each file is replaced as a whole, and doing it twice does no harm. Settings that came into being since go, but
   * for those of a plugin that was not installed then.
   */
  async giveBack(folder: string): Promise<void> {
    const list = await this.list(folder);
    if (list === null) {
      throw new LostSettingsError(`${folder} holds no whole copy of the settings`);
    }
    for (const name of [DREY, ...(await this.pluginIds()).map(pluginFile), ...list.files.filter((file) => file.startsWith('plugins/'))]) {
      await this.giveBackOne(folder, name, list);
    }
  }

  /** The same for Drey Service, which must not run meanwhile: it would write its own copy over them. */
  async giveBackService(folder: string): Promise<void> {
    const list = await this.list(folder);
    if (list !== null) {
      await this.giveBackOne(folder, SERVICE, list);
    }
  }

  private async giveBackOne(folder: string, name: string, list: CopyList): Promise<void> {
    if (list.files.includes(name)) {
      return this.disk.copy(path.join(folder, name), this.placeOf(name));
    }
    const [, id = ''] = name.split('/');
    const cameLater = name.startsWith('plugins/') && !list.installed.includes(id) && (await this.isInstalled(id));
    return cameLater ? undefined : this.disk.remove(this.placeOf(name));
  }

  private placeOf(name: string): string {
    if (name === DREY) {
      return path.join(this.places.userData, 'app-config.json');
    }
    return name === SERVICE ? path.join(this.places.serviceHome, 'config.json') : path.join(this.places.userData, name);
  }

  /** The folders a plugin may have settings in, built-in ones included. A dot folder belongs to an exchange. */
  private async pluginIds(): Promise<readonly string[]> {
    const entries = await entriesOf(path.join(this.places.userData, 'plugins'));
    return entries.filter((entry) => entry.isDirectory() && /^[a-z][a-z0-9-]*$/.test(entry.name)).map(({ name }) => name);
  }

  private async installed(): Promise<readonly string[]> {
    const ids = await this.pluginIds();
    const there = await Promise.all(ids.map((id) => this.isInstalled(id)));
    return ids.filter((_, i) => there[i]);
  }

  private isInstalled(id: string): Promise<boolean> {
    return isThere(path.join(this.places.userData, 'plugins', id, 'plugin.json'));
  }
}
