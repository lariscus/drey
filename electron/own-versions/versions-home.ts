import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { parseReceipt, RECEIPTS_FOLDER, VERSIONS_FOLDER, type VersionReceipt } from '../../shared/own-versions';
import type { Setup, VersionChange, VersionState } from './setup';
import { readObject, versionDisk, type VersionDisk } from './version-files';

/** The format of what Drey itself writes here. A file of another one counts as none. */
const FORMAT = 1;

const HELPER_LOCK = 'helper.lock';

const isSetup = (value: unknown): value is Setup => {
  const { id, drey, plugins, label } = (value ?? {}) as Partial<Setup>;
  return [id, drey, label].every((one) => typeof one === 'string') && typeof plugins === 'object' && plugins !== null;
};

/**
 * The folder of the owner's versions below the home of Drey Service. No agent may read or write there, which is what
 * makes a receipt worth something (ADR-0165).
 */
export class VersionsHome {
  readonly folder: string;

  constructor(
    serviceHome: string,
    readonly disk: VersionDisk = versionDisk,
  ) {
    this.folder = path.join(serviceHome, VERSIONS_FOLDER);
  }

  /** What is kept to be installed: installers, and the packages of plugins as folders. */
  get packages(): string {
    return path.join(this.folder, 'packages');
  }

  get setups(): string {
    return path.join(this.folder, 'setups');
  }

  /** The settings as they were when this setup was left. */
  settingsOf({ id }: Pick<Setup, 'id'>): string {
    return path.join(this.setups, id);
  }

  /** Where a way back puts the settings it replaces, a folder for each. */
  get putAside(): string {
    return path.join(this.folder, 'put-aside');
  }

  /** The names of what the owner changed since the copy, for a helper that cannot compare. */
  get changedSettings(): string {
    return path.join(this.folder, 'changed-settings.json');
  }

  /** What the helper does with the change that is under way. */
  get order(): string {
    return path.join(this.folder, 'order.json');
  }

  /** What it does when the owner asks for the way back; it lies ready all the time. */
  get wayBack(): string {
    return path.join(this.folder, 'way-back.json');
  }

  get log(): string {
    return path.join(this.folder, 'helper.log');
  }

  /** Whether a helper is at work: it holds this file open for itself alone, and Windows lets go of it when it ends. */
  async helperWorks(): Promise<boolean> {
    try {
      await (await fsp.open(path.join(this.folder, HELPER_LOCK), 'r+')).close();
      return false;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code !== 'ENOENT';
    }
  }

  /** The report of a Drey that is up after a change. */
  reportOf(change: string): string {
    return path.join(this.folder, `up-${change}.json`);
  }

  /** Every receipt that can be read. */
  async receipts(): Promise<readonly VersionReceipt[]> {
    const folder = path.join(this.folder, RECEIPTS_FOLDER);
    const names = (await fsp.readdir(folder).catch(() => [])).filter((name) => name.endsWith('.json'));
    const read = await Promise.all(
      names.map(async (name) => {
        const receipt = parseReceipt(await readObject(path.join(folder, name)));
        return receipt !== null && `${receipt.name}.json` === name ? [receipt] : [];
      }),
    );
    return read.flat();
  }

  async state(): Promise<VersionState | null> {
    const value = await this.own<VersionState>('state.json');
    return value !== null && isSetup(value.running) && isSetup(value.worked) && Array.isArray(value.left) ? value : null;
  }

  saveState(state: VersionState): Promise<void> {
    return this.save('state.json', state);
  }

  async change(): Promise<VersionChange | null> {
    const value = await this.own<VersionChange>('change.json');
    return value !== null && isSetup(value.from) && isSetup(value.to) && /^[a-z0-9-]+$/.test(value.id) ? value : null;
  }

  saveChange(change: VersionChange): Promise<void> {
    return this.save('change.json', change);
  }

  /** The change is done, or it does not come about. */
  dropChange(): Promise<void> {
    return this.disk.remove(path.join(this.folder, 'change.json'));
  }

  private save(name: string, value: object): Promise<void> {
    return this.disk.write(path.join(this.folder, name), `${JSON.stringify({ format: FORMAT, ...value }, null, 2)}\n`);
  }

  private async own<T>(name: string): Promise<T | null> {
    const value = await readObject(path.join(this.folder, name));
    return value?.['format'] === FORMAT ? (value as unknown as T) : null;
  }
}
