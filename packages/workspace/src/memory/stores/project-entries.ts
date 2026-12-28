import { archivedMemory, type MemoryArchiveWhy } from '../memory-dream';
import { MEMORY_ARCHIVE_DIR, MEMORY_INDEX_FILE, MEMORY_RESERVED_FILES, isMemoryId, memoryIdFor, type MemoryEntry } from '../memory-entry';
import { parseMemoryEntry, serializeMemoryEntry } from '../memory-file';
import { memoryIndexOf } from '../memory-index';
import { memoryOrder } from '../memory-rank';
import { entryProblem, unsavable } from './entry-problem';
import { MemoryRefused, today, type MemoryAlone, type MemoryFiles } from './memory-store';

/** An entry as its file gives it. */
export interface EntryRead {
  readonly entry: MemoryEntry;
  /** Why its file does not read, so nothing writes over it; null when it does. */
  readonly problem: string | null;
}

export const gone = (id: string): MemoryRefused => new MemoryRefused('gone', `no entry "${id}" is there any more`);
const nameOf = (id: string, sub?: string): string => (sub === undefined ? `${id}.md` : `${sub}/${id}.md`);

/** The lock of one project's memory, by its folder. */
export const projectMemoryLock = (folder: string): string => `project-memory:${folder.replace(/\\/g, '/').toLowerCase()}`;

/** The files of a project's memory: one per entry, the index over them and `archive/` for what left. */
export class ProjectEntries {
  constructor(
    private readonly files: MemoryFiles,
    private readonly alone: MemoryAlone,
    private readonly now: () => Date,
    private readonly changed: (what: string) => Promise<void>,
  ) {}

  /** One read and write, and the index after it from what stands there then. `changed` hears of it once the lock is free: a commit may take long. */
  async step<T>(task: (entries: readonly MemoryEntry[], date: string) => Promise<T>, what: (done: T) => string | null = () => null): Promise<T> {
    const done = await this.alone(projectMemoryLock(this.files.folder), async () => {
      const date = this.date();
      const done = await task(await this.entries(), date);
      const text = memoryIndexOf(await this.entries(), date).text;
      if ((await this.files.read(MEMORY_INDEX_FILE).catch(() => null)) !== text) {
        await this.files.write(MEMORY_INDEX_FILE, text);
      }
      return done;
    });
    const said = what(done);
    if (said !== null) {
      await this.changed(said);
    }
    return done;
  }

  /** In the order by use, the new ones first. */
  async entries(sub?: string): Promise<readonly MemoryEntry[]> {
    return (await this.read(sub)).map(({ entry }) => entry);
  }

  async read(sub?: string): Promise<readonly EntryRead[]> {
    const date = this.date();
    const read = await Promise.all(
      (await this.ids(sub)).map(async (id): Promise<readonly EntryRead[]> => {
        // One file that is no text hides itself, not the others.
        const raw = await this.files.read(nameOf(id, sub)).catch(() => null);
        return raw === null ? [] : [{ entry: parseMemoryEntry(id, raw, date), problem: entryProblem(raw) }];
      }),
    );
    const problems = new Map(read.flat().map(({ entry, problem }) => [entry, problem]));
    return memoryOrder([...problems.keys()], date).map((entry) => ({ entry, problem: problems.get(entry) ?? null }));
  }

  /** An id that neither an entry nor one that left has. */
  async freeId(title: string, date: string): Promise<string> {
    return memoryIdFor(title, date, new Set([...(await this.ids()), ...(await this.ids(MEMORY_ARCHIVE_DIR))]));
  }

  async put(entry: MemoryEntry): Promise<MemoryEntry> {
    refuseUnsavable(entry);
    await this.files.write(nameOf(entry.id), serializeMemoryEntry(entry));
    return entry;
  }

  /** Writes a use count, where the file can be written back whole. */
  async count(entry: MemoryEntry): Promise<void> {
    if (unsavable(entry) === null && (await this.problemOf(entry.id)) === null) {
      await this.files.write(nameOf(entry.id), serializeMemoryEntry(entry));
    }
  }

  /** A copy under a name that is free there. */
  async archive(entry: MemoryEntry, why: MemoryArchiveWhy, date: string, by?: string): Promise<MemoryEntry> {
    const taken = new Set(await this.ids(MEMORY_ARCHIVE_DIR));
    let free = entry.id;
    for (let n = 2; taken.has(free); n += 1) {
      free = `${entry.id}-${n}`;
    }
    const left = { ...archivedMemory(entry, why, date, by), id: free };
    await this.files.write(nameOf(free, MEMORY_ARCHIVE_DIR), serializeMemoryEntry(left));
    return left;
  }

  /** The entry leaves for the archive. The caller has asked `refuseBroken`. */
  async leave(entry: MemoryEntry, why: MemoryArchiveWhy, date: string, by?: string): Promise<MemoryEntry> {
    const left = await this.archive(entry, why, date, by);
    await this.files.remove(nameOf(entry.id));
    return left;
  }

  /** Of the archive, once it stands among the entries again. */
  forget(id: string): Promise<void> {
    return this.files.remove(nameOf(id, MEMORY_ARCHIVE_DIR));
  }

  /** What was not read would be written back as its defaults, so such a file is never replaced. */
  async refuseBroken(id: string, sub?: string): Promise<void> {
    const problem = await this.problemOf(id, sub);
    if (problem !== null) {
      throw new MemoryRefused('unreadable', `${id}.md cannot be read: ${problem}`);
    }
  }

  private date(): string {
    return today(this.now());
  }

  private async ids(sub?: string): Promise<readonly string[]> {
    const names = await this.files.names(sub);
    return names.filter((name) => name.endsWith('.md') && !MEMORY_RESERVED_FILES.has(name)).map((name) => name.slice(0, -3)).filter(isMemoryId);
  }

  private async problemOf(id: string, sub?: string): Promise<string | null> {
    const raw = await this.files.read(nameOf(id, sub));
    return raw === null ? null : entryProblem(raw);
  }
}

/** Asked before the first file is written, where a step writes several. */
export function refuseUnsavable(entry: MemoryEntry): void {
  const problem = unsavable(entry);
  if (problem !== null) {
    throw new MemoryRefused('unreadable', problem);
  }
}

export function foundIn(entries: readonly MemoryEntry[], id: string): MemoryEntry {
  const entry = entries.find((one) => one.id === id);
  if (entry === undefined) {
    throw gone(id);
  }
  return entry;
}
