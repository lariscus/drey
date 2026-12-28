/**
 * Per-plugin config: `<userData>/plugins/<id>/config.json`, one flat JSON
 * object of keys the plugin set through `ctx.config` / `api.settings`.
 *
 * Built-in plugins get their config here too — their code folder may live
 * inside the asar (read-only), and plugin config is app data (ADR-0010),
 * not vault content. Writes are atomic (tmp + rename) so a crash mid-write
 * cannot truncate the file; reads are cached (write-through) so the get
 * path never touches disk after the first call. A `set` puts its one key on
 * what the file holds then: a second Drey on the same data writes it too.
 *
 * A damaged file is moved to `config.json.corrupt-<time>` and the plugin
 * starts from nothing. A file that cannot be read (another program holds
 * it) may be whole: it stays, a `get` answers nothing and asks the disk
 * again next time, and a `set` is refused while it lasts. After it, a `set`
 * of a key whose `get` got no answer is refused as long as the file holds a
 * value for it that this side of the plugin has not read: the new value may
 * rest on "nothing stored". Other keys are saved, after a copy of the file.
 * The owner is told either way (`unreadable-files.ts`).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PLUGIN_ID_PATTERN } from '../../shared/plugin-api';
import { corruptPathFor, parseJsonObject, retryWhileHeld, unreadPathFor } from '../safe-file';
import { unreadableFiles, type UnreadableFile } from '../unreadable-files';

/** The disk ops the store needs — a seam so specs can defer and inspect. */
export interface ConfigIo {
  readFile(path: string): Promise<string>;
  writeFile(path: string, text: string): Promise<void>;
  mkdir(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  copy(from: string, to: string): Promise<void>;
}

const nodeIo: ConfigIo = {
  readFile: (file) => fs.promises.readFile(file, 'utf8'),
  writeFile: (file, text) => fs.promises.writeFile(file, text, 'utf8'),
  mkdir: (dir) => fs.promises.mkdir(dir, { recursive: true }).then(() => undefined),
  rename: (from, to) => fs.promises.rename(from, to),
  copy: (from, to) => fs.promises.copyFile(from, to),
};

const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException | null)?.code === 'ENOENT';
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Who asks: the main side, or a window by its id. What one has read, the other does not know. */
export type ConfigSide = 'main' | `window ${number}`;

export class PluginConfigStore {
  private readonly cache = new Map<string, Record<string, unknown>>();
  /** Serializes a plugin's read-modify-write rounds (one promise tail per id). */
  private readonly rounds = new Map<string, Promise<unknown>>();
  /** Plugins whose file was there but could not be read; it is copied before it is written. */
  private readonly unread = new Set<string>();

  /** Keys a side asked for and got no answer to, by {@link askedKey}; an answer or a save takes one out. */
  private readonly unanswered = new Set<string>();

  /** Plugins whose last write failed: the cache holds what the file does not. */
  private readonly unwritten = new Set<string>();

  constructor(
    private readonly pluginsRoot: string,
    private readonly io: ConfigIo = nodeIo,
    private readonly report: (problem: UnreadableFile) => void = (problem) => unreadableFiles.add(problem),
  ) {}

  async get<T>(pluginId: string, key: string, side: ConfigSide = 'main'): Promise<T | undefined> {
    const config = await this.readAll(pluginId);
    if (config === null) {
      this.unanswered.add(askedKey(pluginId, side, key));
      return undefined;
    }
    this.unanswered.delete(askedKey(pluginId, side, key));
    return config[key] as T | undefined;
  }

  async set<T>(pluginId: string, key: string, value: T, side: ConfigSide = 'main'): Promise<void> {
    assertPluginId(pluginId);
    return this.enqueue(pluginId, async () => {
      // Copy — the cached object must never be mutated in place, or a
      // concurrent read observes a half-applied round. The base comes
      // from the cache or straight from disk — never from `readAll`,
      // whose round would queue behind THIS one (a deadlock).
      const held = this.cache.get(pluginId);
      const stored = held === undefined ? await this.readFromDisk(pluginId) : await this.latest(pluginId, held);
      const asked = askedKey(pluginId, side, key);
      if (this.unanswered.has(asked) && stored[key] !== undefined) {
        throw new Error(`"${key}" of "${pluginId}" could not be read before and has a value, so it is not saved over: read it again first`);
      }
      this.unanswered.delete(asked); // nothing was stored: the empty answer was right
      const config = { ...stored, [key]: value };
      await this.keepUnread(pluginId);
      this.cache.set(pluginId, config); // write-through: the next get never waits for the disk
      const file = this.fileFor(pluginId);
      this.unwritten.add(pluginId);
      await this.io.mkdir(path.dirname(file));
      const tmp = `${file}.tmp`;
      await this.io.writeFile(tmp, JSON.stringify(config, null, 2));
      await this.io.rename(tmp, file);
      this.unwritten.delete(pluginId);
    });
  }

  /** What the file holds now, or `held` when it cannot be used; what could not be written yet goes on top. */
  private async latest(pluginId: string, held: Record<string, unknown>): Promise<Record<string, unknown>> {
    const text = await retryWhileHeld(() => this.io.readFile(this.fileFor(pluginId))).catch(() => '');
    const parsed = parseJsonObject(text);
    if (!('value' in parsed)) {
      return held;
    }
    return this.unwritten.has(pluginId) ? { ...parsed.value, ...held } : parsed.value;
  }

  /** Reads (and caches) the whole config object; missing or damaged file -> `{}`; not readable -> null, uncached. */
  private async readAll(pluginId: string): Promise<Record<string, unknown> | null> {
    assertPluginId(pluginId);
    const cached = this.cache.get(pluginId);
    if (cached !== undefined) {
      return cached;
    }
    return this.enqueue(pluginId, async () => {
      // A concurrent set() may have cached a newer config while this
      // read was pending — the cache wins over the stale disk state.
      const raced = this.cache.get(pluginId);
      if (raced !== undefined) {
        return raced;
      }
      try {
        const config = await this.readFromDisk(pluginId);
        this.cache.set(pluginId, config);
        return config;
      } catch {
        return null; // Reported; a file that cannot be read now never blocks the plugin.
      }
    });
  }

  /** One disk read, no cache and no queue: the caller decides both. Throws when the file is there but cannot be read. */
  private async readFromDisk(pluginId: string): Promise<Record<string, unknown>> {
    const file = this.fileFor(pluginId);
    let text: string;
    try {
      text = await retryWhileHeld(() => this.io.readFile(file));
    } catch (error) {
      if (isMissing(error)) {
        return {};
      }
      this.unread.add(pluginId);
      this.report({ filePath: file, backupPath: null, leftInPlace: true, reason: messageOf(error) });
      throw new Error(`The settings file of "${pluginId}" cannot be read right now, so nothing is saved over it: ${messageOf(error)}`);
    }
    const parsed = parseJsonObject(text);
    if ('value' in parsed) {
      return parsed.value;
    }
    await this.setAside(pluginId, file, parsed.damage);
    return {};
  }

  /** Moves a damaged file away, or copies it; when neither works the next `set` tries again before it writes. */
  private async setAside(pluginId: string, file: string, reason: string): Promise<void> {
    const backupPath = corruptPathFor(file);
    const kept = await this.io
      .rename(file, backupPath)
      .catch(() => this.io.copy(file, backupPath))
      .then(() => true, () => false);
    if (!kept) {
      this.unread.add(pluginId);
    }
    this.report({ filePath: file, backupPath: kept ? backupPath : null, leftInPlace: false, reason });
  }

  /** Copies a file nobody could read before it is overwritten; without a copy the write is refused. */
  private async keepUnread(pluginId: string): Promise<void> {
    if (!this.unread.has(pluginId)) {
      return;
    }
    const file = this.fileFor(pluginId);
    await this.io.copy(file, unreadPathFor(file)).catch((error: unknown) => {
      if (!isMissing(error)) {
        throw error;
      }
    });
    this.unread.delete(pluginId);
  }

  /** One promise tail per plugin id: rounds never interleave, the tail self-cleans. */
  private enqueue<T>(pluginId: string, op: () => Promise<T>): Promise<T> {
    const previous = this.rounds.get(pluginId) ?? Promise.resolve();
    const result = previous.then(op);
    const settled = result.catch(() => undefined);
    this.rounds.set(pluginId, settled);
    void settled.then(() => {
      if (this.rounds.get(pluginId) === settled) {
        this.rounds.delete(pluginId);
      }
    });
    return result;
  }

  private fileFor(pluginId: string): string {
    return path.join(this.pluginsRoot, pluginId, 'config.json');
  }
}

/** One key as one side of one plugin asked for it. */
const askedKey = (pluginId: string, side: ConfigSide, key: string): string => `${pluginId}\0${side}\0${key}`;

function assertPluginId(pluginId: string): void {
  if (!PLUGIN_ID_PATTERN.test(pluginId)) {
    throw new Error(`invalid plugin id "${pluginId}"`);
  }
}
