import { createHash } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { atomicReplace } from '../../../packages/workspace/src/atomic-note-write';
import type { SecretSetting } from '../../../shared/plugin-api/service-part';
import { SecretSettings } from './config-secrets';
import { ConfigUnreadableError } from './config-unreadable-error';
import type { SharedSettings } from './part-settings';

/** Test seams: the platform whose file rights apply (the process's by default), the file read and its retry pauses. */
export interface FileConfigStoreOptions {
  readonly platform?: NodeJS.Platform;
  readonly readFile?: (file: string) => Promise<Buffer>;
  readonly retryDelaysMs?: readonly number[];
}

/** D-351: a read that a scanner or an editor holds for a moment is tried again after these pauses before it counts as unreadable. */
const READ_RETRY_DELAYS_MS: readonly number[] = [50, 250];
const HELD_CODES: readonly string[] = ['EBUSY', 'EPERM', 'EACCES'];

/**
 * The standalone engine's config store (ADR-0088): a JSON file in the
 * engine home (`~/.drey-engine/config.json`). Same key/value shape the
 * Drey plugin context exposes (`config.get`/`config.set`), so the remote
 * service and the handover readers run unchanged on both hosts. Atomic
 * write (temp + rename). D-351: a missing file is an empty config; a file
 * that exists but does not read as a JSON object is never {}: every read and
 * write rejects with {@link ConfigUnreadableError}, a byte copy is kept beside
 * it, and the next call reads the file again (a repaired file is taken).
 *
 * D-248: the settings the parts name as secret (`config-secrets.ts`) live in memory
 * only. A read leaves them out of what the file held (an older version's
 * key is not used), a write leaves them out of the file, and the file is
 * the owner's alone (0600) where the OS has modes; Windows keeps the home
 * folder's inherited rights.
 */
export class FileConfigStore implements SharedSettings {
  private cache: Record<string, unknown> | null = null;
  private loading: Promise<Record<string, unknown>> | null = null;
  private writes: Promise<void> = Promise.resolve();
  /** The file as last read held a key from an older version. */
  private diskHeldSecret = false;
  /** The secret keys set in this process (Drey pushed its connection; a cleared key counts). */
  private readonly received = new Set<string>();
  private readonly mode: number | undefined;
  private readonly readFile: (file: string) => Promise<Buffer>;
  private readonly retryDelaysMs: readonly number[];
  private readonly secrets: SecretSettings;

  constructor(
    private readonly file: string,
    secrets: readonly SecretSetting[],
    options: FileConfigStoreOptions = {},
  ) {
    this.secrets = new SecretSettings(secrets);
    this.mode = (options.platform ?? process.platform) === 'win32' ? undefined : 0o600;
    this.readFile = options.readFile ?? ((file) => fsp.readFile(file));
    this.retryDelaysMs = options.retryDelaysMs ?? READ_RETRY_DELAYS_MS;
  }

  /** One read of the file, shared: overlapping first calls once each installed their own copy and lost each other's keys (D-89). */
  private load(): Promise<Record<string, unknown>> {
    if (this.cache !== null) {
      return Promise.resolve(this.cache);
    }
    this.loading ??= this.readDisk().then(
      (data) => (this.cache ??= data),
      (error: unknown) => {
        this.loading = null;
        throw error;
      },
    );
    return this.loading;
  }

  private async readDisk(): Promise<Record<string, unknown>> {
    const bytes = await this.readHeld();
    if (bytes === null) {
      return {};
    }
    const data = objectOf(bytes.toString('utf8'));
    if (data === null) {
      throw new ConfigUnreadableError(this.file, 'it is not a JSON object', await this.keepCopy(bytes));
    }
    this.diskHeldSecret = this.secrets.heldBy(data);
    return this.secrets.without(data);
  }

  /** The file's bytes, null when it is missing; a read held by another program (EBUSY, EPERM, EACCES) is tried again briefly. */
  private async readHeld(): Promise<Buffer | null> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.readFile(this.file);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code ?? '';
        if (code === 'ENOENT') {
          return null;
        }
        const pause = this.retryDelaysMs[attempt];
        if (!HELD_CODES.includes(code) || pause === undefined) {
          throw new ConfigUnreadableError(this.file, String(error), null);
        }
        await new Promise((resolve) => setTimeout(resolve, pause));
      }
    }
  }

  /** D-351: the unreadable bytes as read and hashed, once per content, beside the file; an existing copy is never replaced. */
  private async keepCopy(bytes: Buffer): Promise<string | null> {
    const copy = `${this.file}.unreadable-${createHash('sha256').update(bytes).digest('hex').slice(0, 8)}`;
    try {
      await fsp.writeFile(copy, bytes, { flag: 'wx', ...(this.mode !== undefined ? { mode: this.mode } : {}) });
      return copy;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'EEXIST' ? copy : null;
    }
  }

  async get<T>(key: string): Promise<T | undefined> {
    const data = await this.load();
    return data[key] as T | undefined;
  }

  /** Every key, a copy. */
  async all(): Promise<Readonly<Record<string, unknown>>> {
    return { ...(await this.load()) };
  }

  async set<T>(key: string, value: T): Promise<void> {
    const data = await this.load();
    data[key] = value;
    this.noteSecret(key);
    await this.persist(data);
  }

  /** Several keys in one atomic write: a reader sees all of them or none. */
  async setMany(entries: readonly (readonly [string, unknown])[]): Promise<void> {
    const data = await this.load();
    for (const [key, value] of entries) {
      data[key] = value;
      this.noteSecret(key);
    }
    await this.persist(data);
  }

  /** Removes a key (a retired setting); a key that is not there writes nothing. */
  async delete(key: string): Promise<void> {
    const data = await this.load();
    if (!(key in data)) {
      return;
    }
    delete data[key];
    await this.persist(data);
  }

  /** D-248: whether Drey has pushed its connection keys to this store since the process started. */
  secretsReceived(): boolean {
    return this.received.size > 0;
  }

  secretReceived(key: string): boolean {
    return this.received.has(key);
  }

  /**
   * D-248: a file an older version wrote with a key in it is written again without it (the other
   * settings kept). Resolves whether it did; a file without a key is not touched.
   */
  async dropStoredSecrets(): Promise<boolean> {
    const data = await this.load();
    if (!this.diskHeldSecret) {
      return false;
    }
    await this.persist(data);
    return true;
  }

  /**
   * D-248: the temp files an older version's crashed write left beside the file may hold a key;
   * they are removed. Two names, nothing else: `atomicReplace`'s `.<name>.<8 hex>.tmp`, and the
   * single `<name>.tmp` every write used before D-89 (2026-11-17). Only safe before this
   * process's first write while no other process writes the file: the service's boot claim.
   * Resolves how many it removed.
   */
  async removeLeftoverTemps(): Promise<number> {
    const real = await fsp.realpath(this.file).catch(() => this.file);
    const name = path.basename(real).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const shape = new RegExp(`^(?:\\.${name}\\.[0-9a-f]{8}|${name})\\.tmp$`);
    const entries = await fsp.readdir(path.dirname(real)).catch(() => [] as string[]);
    const leftovers = entries.filter((entry) => shape.test(entry));
    for (const entry of leftovers) {
      await fsp.rm(path.join(path.dirname(real), entry), { force: true });
    }
    return leftovers.length;
  }

  private noteSecret(key: string): void {
    if (this.secrets.carries(key)) {
      this.received.add(key);
    }
  }

  /**
   * One write at a time, in call order, each through its own temp file (D-89):
   * two overlapping `set`s once shared `config.json.tmp`, and the second rename
   * found it gone. A failed write rejects its own caller only.
   */
  private persist(data: Record<string, unknown>): Promise<void> {
    this.cache = data;
    const text = JSON.stringify(this.secrets.without(data), null, 2);
    const write = this.writes.then(async () => {
      await fsp.mkdir(path.dirname(this.file), { recursive: true });
      await atomicReplace(this.file, text, this.mode === undefined ? {} : { mode: this.mode });
      this.diskHeldSecret = false;
    });
    this.writes = write.catch(() => undefined);
    return write;
  }
}

/** The file's text as a key/value object; null when it is not JSON or not an object. */
function objectOf(text: string): Record<string, unknown> | null {
  try {
    const data: unknown = JSON.parse(text);
    return typeof data === 'object' && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
