import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { parseReceipt, RECEIPTS_FOLDER, VERSIONS_FOLDER, type VersionReceipt } from '../../shared/own-versions';
import type { Setup, VersionChange, VersionState } from './setup';
import { DamagedError, readObject, UnreadableError, versionDisk, type VersionDisk } from './version-files';

/** The format of what Drey itself writes here. A file of another one is a file it cannot read. */
const FORMAT = 1;

const HELPER_LOCK = 'helper.lock';

/** It becomes a part of file names. */
const CHANGE_ID = /^[a-z0-9-]+$/;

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

  /** The change that is not finished, as an order for the helper (`HelperOrder`). It is there until Drey has settled it. */
  get changeFile(): string {
    return path.join(this.folder, 'change.json');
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
      const { code } = error as NodeJS.ErrnoException;
      if (code === 'ENOENT' || code === 'EBUSY') {
        return code === 'EBUSY';
      }
      throw new UnreadableError(path.join(this.folder, HELPER_LOCK), error);
    }
  }

  /** Tells a helper that this Drey is up. Without one that is at work nobody waits, and nothing is written. */
  async report(now: Date): Promise<void> {
    if (await this.helperWorks().catch(() => true)) {
      await this.disk.write(path.join(this.folder, 'up.json'), JSON.stringify({ format: FORMAT, pid: process.pid, at: now.toISOString() }));
    }
  }

  /** Every receipt that can be read. One that cannot is not offered. */
  async receipts(): Promise<readonly VersionReceipt[]> {
    const folder = path.join(this.folder, RECEIPTS_FOLDER);
    const names = (await fsp.readdir(folder).catch(() => [])).filter((name) => name.endsWith('.json'));
    const read = await Promise.all(
      names.map(async (name) => {
        const receipt = parseReceipt(await readObject(path.join(folder, name)).catch(() => null));
        return receipt !== null && `${receipt.name}.json` === name ? [receipt] : [];
      }),
    );
    return read.flat();
  }

  /** Null before the first note. */
  state(): Promise<VersionState | null> {
    return this.own<VersionState>('state.json', ({ running, worked, left }) => isSetup(running) && isSetup(worked) && Array.isArray(left));
  }

  /** Puts a copy of notes that say nothing any more beside them, before new ones take their place. */
  keepDamaged(): Promise<void> {
    return this.disk.copy(path.join(this.folder, 'state.json'), path.join(this.folder, 'state-damaged.json'));
  }

  saveState(state: VersionState): Promise<void> {
    return this.save('state.json', state);
  }

  /** Null when none is under way. */
  async change(): Promise<VersionChange | null> {
    const order = await this.own<{ readonly change?: VersionChange }>('change.json', ({ change }) => isSetup(change?.from) && isSetup(change?.to) && CHANGE_ID.test(change!.id));
    return order?.change ?? null;
  }

  /** The change is done, or it does not come about. */
  dropChange(): Promise<void> {
    return this.disk.remove(this.changeFile);
  }

  private save(name: string, value: object): Promise<void> {
    return this.disk.write(path.join(this.folder, name), `${JSON.stringify({ format: FORMAT, ...value }, null, 2)}\n`);
  }

  /** Null only when there is no such file: another one says something Drey does not know. */
  private async own<T>(name: string, fits: (value: T) => boolean): Promise<T | null> {
    const file = path.join(this.folder, name);
    const value = await readObject(file);
    if (value !== null && (value['format'] !== FORMAT || !fits(value as unknown as T))) {
      throw new DamagedError(file, 'it is of another format');
    }
    return value as unknown as T | null;
  }
}
