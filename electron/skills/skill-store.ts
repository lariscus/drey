import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { withForeignSources } from '../../shared/vault-tools';

export interface SkillAt {
  readonly vaultId: string;
  readonly path: string;
}

/** The copy the owner put into use: the only text of a skill a model is given by itself. */
export interface SkillVersion {
  readonly text: string;
  readonly pressedAt: number;
  /** The sources of text from others that went into it, those of the versions it was made from among them; absent: none. */
  readonly foreign?: readonly string[];
  /** Seen deleted since: it counts again only when the file is back with this very text. */
  readonly missing?: true;
}

/** What Drey keeps about one file of a prompts folder. */
export interface SkillRecord {
  readonly path: string;
  readonly version?: SkillVersion;
  /** The model may take it by itself. */
  readonly byItself: boolean;
  /** The sources of text from others the chats had read that wrote the draft, since the last press. */
  readonly foreign: readonly string[];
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

  /** The owner's press: `text` is in use from now on. Whose text went into it stays with it; `marked` names its folder where that holds text from others. */
  press(at: SkillAt, text: string, pressedAt: number, marked: readonly string[] = []): Promise<void> {
    return this.change(at, (record) => {
      const foreign = withForeignSources(record.version?.foreign ?? [], [...record.foreign, ...marked]);
      return { ...record, version: { text, pressedAt, ...(foreign.length === 0 ? {} : { foreign }) }, foreign: [] };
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
    const raw: unknown = JSON.parse(text);
    if (!Array.isArray(raw) || !raw.every(isRecord)) {
      throw new Error(`${this.fileOf(vaultId)} does not hold the skills in use.`);
    }
    return raw;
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
    return path.join(this.options.root, `${encodeURIComponent(vaultId)}.json`);
  }
}

const isUnder = (at: string, folder: string): boolean => keyOf(at) === keyOf(folder) || keyOf(at).startsWith(`${keyOf(folder)}/`);

function isRecord(value: unknown): value is SkillRecord {
  const record = value as Partial<SkillRecord> | null;
  if (record === null || typeof record !== 'object' || typeof record.path !== 'string' || typeof record.byItself !== 'boolean' || !Array.isArray(record.foreign)) {
    return false;
  }
  const { version } = record;
  return version === undefined || (typeof version === 'object' && version !== null && typeof version.text === 'string' && typeof version.pressedAt === 'number' && (version.foreign === undefined || Array.isArray(version.foreign)));
}
