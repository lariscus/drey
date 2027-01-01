import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { parseSkillRecords, skillRecordsFile, type SkillFile, type SkillRecord } from '../../shared/skills';
import { withForeignSources } from '../../shared/vault-tools';

export interface SkillAt {
  readonly vaultId: string;
  readonly path: string;
}

export interface SkillStoreOptions {
  /** `<userData>/skills`: outside every vault, so no tool, program or sync that works on files of a vault reaches it. */
  readonly root: string;
  readonly replace: (file: string, text: string) => Promise<void>;
  readonly locks?: { forName<T>(name: string, task: () => Promise<T>): Promise<T> };
}

const fresh = (at: string): SkillRecord => ({ path: at, byItself: true, foreign: [] });
const keyOf = (at: string): string => at.toLowerCase();

/**
 * The versions in use (ADR-0181), one file per vault: `<root>/<vaultId>.json`. A file that cannot be read puts nothing
 * into use and is not written over: every change of it fails until it can be.
 */
export class SkillStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: SkillStoreOptions) {}

  records(vaultId: string): Promise<readonly SkillRecord[]> {
    return this.read(vaultId);
  }

  async record(at: SkillAt): Promise<SkillRecord | null> {
    return (await this.read(at.vaultId)).find((one) => keyOf(one.path) === keyOf(at.path)) ?? null;
  }

  /** The owner's press: `text` and the `files` beside it are in use from now on. Whose text went into it stays with it; `marked` names its folder where that holds text from others. */
  press(at: SkillAt, { text, files }: { readonly text: string; readonly files: readonly SkillFile[] }, pressedAt: number, marked: readonly string[] = []): Promise<void> {
    return this.change(at, (record) => {
      const foreign = withForeignSources(record.version?.foreign ?? [], [...record.foreign, ...marked]);
      return { ...record, version: { text, ...(files.length === 0 ? {} : { files }), pressedAt, ...(foreign.length === 0 ? {} : { foreign }) }, foreign: [] };
    });
  }

  setByItself(at: SkillAt, byItself: boolean): Promise<void> {
    return this.change(at, (record) => ({ ...record, byItself }));
  }

  noteForeign(at: SkillAt, sources: readonly string[]): Promise<void> {
    return this.change(at, (record) => ({ ...record, foreign: withForeignSources(record.foreign, sources) }));
  }

  /** The file was found gone; its version waits for the same text to come back. */
  noteMissing(at: SkillAt): Promise<void> {
    return this.change(at, (record) => (record.version === undefined ? record : { ...record, version: { ...record.version, missing: true } }));
  }

  /** The file is back: with the text that was in use it is in use again, with another one it is a draft. */
  noteBack(at: SkillAt, same: boolean): Promise<void> {
    return this.change(at, ({ version, ...record }) => {
      if (version === undefined || !same) {
        return record;
      }
      const { missing: _missing, ...back } = version;
      return { ...record, version: back };
    });
  }

  /** The file, or everything under a folder, was deleted in Drey. */
  forget(gone: SkillAt): Promise<void> {
    return this.alone(gone.vaultId, () => this.drop(gone));
  }

  /** The records follow a file or a folder that was renamed or moved in Drey. */
  async rename(from: SkillAt, to: SkillAt): Promise<void> {
    const moving = async (): Promise<readonly SkillRecord[]> => (await this.read(from.vaultId)).filter((one) => isUnder(one.path, from.path)).map((one) => ({ ...one, path: to.path + one.path.slice(from.path.length) }));
    if (from.vaultId === to.vaultId) {
      return this.alone(from.vaultId, async () => this.land(to.vaultId, await moving(), (one) => isUnder(one.path, from.path)));
    }
    const landed = await this.alone(from.vaultId, moving);
    await this.alone(to.vaultId, () => this.land(to.vaultId, landed));
    await this.forget(from);
  }

  /** Under the lock of the vault: `landed` take the place of what is at their paths, and `gone` goes. */
  private async land(vaultId: string, landed: readonly SkillRecord[], gone: (one: SkillRecord) => boolean = () => false): Promise<void> {
    if (landed.length > 0) {
      const at = new Set(landed.map((one) => keyOf(one.path)));
      await this.save(vaultId, [...(await this.read(vaultId)).filter((one) => !at.has(keyOf(one.path)) && !gone(one)), ...landed]);
    }
  }

  /** Under the lock of the vault. */
  private async drop(gone: SkillAt): Promise<void> {
    const records = await this.read(gone.vaultId);
    const kept = records.filter((one) => !isUnder(one.path, gone.path));
    if (kept.length < records.length) {
      await this.save(gone.vaultId, kept);
    }
  }

  private change(at: SkillAt, make: (record: SkillRecord) => SkillRecord): Promise<void> {
    return this.alone(at.vaultId, async () => {
      const records = await this.read(at.vaultId);
      const before = records.find((one) => keyOf(one.path) === keyOf(at.path));
      const after = make(before ?? fresh(at.path));
      await this.save(at.vaultId, [...records.filter((one) => one !== before), after]);
    });
  }

  private async read(vaultId: string): Promise<readonly SkillRecord[]> {
    let text: string;
    try {
      text = await fsp.readFile(this.fileOf(vaultId), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }
    const records = parseSkillRecords(text);
    if (records === null) {
      throw new Error(`${this.fileOf(vaultId)} does not hold the skills in use.`);
    }
    return records;
  }

  private async save(vaultId: string, records: readonly SkillRecord[]): Promise<void> {
    await fsp.mkdir(this.options.root, { recursive: true });
    await this.options.replace(this.fileOf(vaultId), JSON.stringify(records));
  }

  /** One change at a time, in this process and across processes. */
  private alone<T>(vaultId: string, task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(() => this.options.locks?.forName(`skills:${vaultId}`, task) ?? task());
    this.queue = next.catch(() => undefined);
    return next;
  }

  private fileOf(vaultId: string): string {
    return path.join(this.options.root, skillRecordsFile(vaultId));
  }
}

const isUnder = (at: string, folder: string): boolean => keyOf(at) === keyOf(folder) || keyOf(at).startsWith(`${keyOf(folder)}/`);
