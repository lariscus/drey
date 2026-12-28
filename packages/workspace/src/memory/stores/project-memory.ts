import { archivedMemory } from '../memory-dream';
import { MEMORY_ARCHIVE_DIR, MEMORY_BODY_MAX, MEMORY_INDEX_FILE, MEMORY_RESERVED_FILES, MEMORY_TITLE_MAX, NO_USE, isMemoryId, memoryIdFor, memoryLine, memoryText, type MemoryEntry } from '../memory-entry';
import { parseMemoryEntry, serializeMemoryEntry } from '../memory-file';
import { memoryIndexOf } from '../memory-index';
import { memoryOrder } from '../memory-rank';
import { entryProblem, unsavable } from './entry-problem';
import { MemoryRefused, today, type MemoryAlone, type MemoryFiles, type MemoryItem, type MemoryLeft, type MemoryStore, type MemoryWords } from './memory-store';

/** A title is a glance: a longer sentence is cut there, its whole text stands below. */
const TITLE_SHOWN = 120;

const WHY = { deleted: 'deleted', replaced: 'refuted', undone: 'deleted' } as const;

function itemOf(entry: MemoryEntry): MemoryItem {
  const { id, title, body, source, updated, extra } = entry;
  const by = source.kind === 'owner' ? 'owner' : source.kind === 'pia' ? 'pia' : 'agents';
  const left = extra['archived'];
  return { id, about: 'project', title, text: body === '' ? title : body, date: updated ?? source.date, by, ...(left === undefined ? {} : { left: String(left) }) };
}

const gone = (id: string): MemoryRefused => new MemoryRefused('gone', `no entry "${id}" is there any more`);
const archived = (id: string): string => `${MEMORY_ARCHIVE_DIR}/${id}.md`;
const key = (text: string): string => text.replace(/\s+/g, ' ').trim().replace(/[.!…]+$/, '').toLowerCase();

/** The lock of one project's memory, by its folder. */
export const projectMemoryLock = (folder: string): string => `project-memory:${folder.replace(/\\/g, '/').toLowerCase()}`;

/**
 * What is known about a project: `.drey/memory/` in its main folder, one file per entry, the index over them and
 * `archive/` for what left. Crew's agents read and write the same files, so each change reads them again, touches only
 * the files it means and writes the index from what stands there then.
 */
export class ProjectMemory implements MemoryStore {
  constructor(
    private readonly files: MemoryFiles,
    private readonly alone: MemoryAlone,
    private readonly now: () => Date,
    /** After each change, in the words a commit says it with; a use count is no change. */
    private readonly changed: (what: string) => Promise<void> = async () => undefined,
  ) {}

  /** In the order by use, the new ones first. */
  async list(): Promise<readonly MemoryItem[]> {
    return (await this.entries()).map(itemOf);
  }

  async removed(): Promise<readonly MemoryItem[]> {
    const items = (await this.entries(MEMORY_ARCHIVE_DIR)).map(itemOf);
    return items.sort((a, b) => (b.left ?? '').localeCompare(a.left ?? ''));
  }

  keep(text: string, words: MemoryWords): Promise<{ readonly item: MemoryItem; readonly already: boolean }> {
    return this.step(async (entries, date) => {
      const body = fitting(text);
      const same = entries.find((entry) => key(entry.body) === key(body));
      if (same !== undefined) {
        return { item: itemOf(same), already: true };
      }
      const title = memoryLine(body, TITLE_SHOWN);
      const taken = new Set([...entries.map(({ id }) => id), ...(await this.ids(MEMORY_ARCHIVE_DIR))]);
      const entry: MemoryEntry = { id: memoryIdFor(title, date, taken), title, body, source: { kind: words === 'confirmed' ? 'pia' : 'owner', date }, use: NO_USE, extra: {} };
      await this.put(entry);
      return { item: itemOf(entry), already: false };
    }, ({ item, already }) => (already ? null : `store ${item.id}`));
  }

  change(id: string, words: { readonly title?: string; readonly text: string }): Promise<MemoryItem> {
    return this.step(async (entries, date) => {
      const entry = this.found(entries, id);
      const body = fitting(words.text);
      const title = memoryLine(words.title ?? '', MEMORY_TITLE_MAX) || memoryLine(body, TITLE_SHOWN);
      const changed: MemoryEntry = { ...entry, title, body, source: { ...entry.source, kind: 'owner' }, updated: date };
      await this.refuseBroken(id);
      if (title !== entry.title || body !== entry.body) {
        await this.archive(entry, 'replaced', date);
      }
      await this.put(changed);
      return itemOf(changed);
    }, () => `edit ${id}`);
  }

  remove(id: string, why: MemoryLeft, by?: string): Promise<MemoryItem> {
    return this.step(async (entries, date) => {
      const entry = this.found(entries, id);
      await this.refuseBroken(id);
      const left = await this.archive(entry, why, date, by);
      await this.files.remove(`${id}.md`);
      return itemOf(left);
    }, () => (by === undefined ? `delete ${id}` : `correct ${id} with ${by}`));
  }

  restore(id: string): Promise<MemoryItem> {
    return this.step(async (entries) => {
      const raw = isMemoryId(id) ? await this.files.read(archived(id)) : null;
      if (raw === null) {
        throw gone(id);
      }
      await this.refuseBroken(id, MEMORY_ARCHIVE_DIR);
      const { extra, ...entry } = parseMemoryEntry(id, raw, today(this.now()));
      const kept = Object.fromEntries(Object.entries(extra).filter(([name]) => !['archived', 'archived-why', 'merged-into'].includes(name)));
      const back: MemoryEntry = { ...entry, id: entries.some((live) => live.id === id) ? memoryIdFor(entry.title, today(this.now()), new Set([...entries.map((live) => live.id), id])) : id, extra: kept };
      await this.put(back);
      await this.files.remove(archived(id));
      return itemOf(back);
    }, (item) => `restore ${item.id}`);
  }

  /** Counts that these were read, once a day each: what helps stays in front. */
  used(ids: readonly string[]): Promise<void> {
    return this.step(async (entries, date) => {
      for (const entry of entries.filter(({ id, use }) => ids.includes(id) && use.lastUsed !== date)) {
        const counted = { ...entry, use: { ...entry.use, used: entry.use.used + 1, lastUsed: date } };
        if (unsavable(counted) === null && (await this.problemOf(entry.id)) === null) {
          await this.files.write(`${entry.id}.md`, serializeMemoryEntry(counted));
        }
      }
    });
  }

  /** One read and write, and the index after it from what stands there then. */
  private step<T>(task: (entries: readonly MemoryEntry[], date: string) => Promise<T>, what: (done: T) => string | null = () => null): Promise<T> {
    return this.alone(projectMemoryLock(this.files.folder), async () => {
      const date = today(this.now());
      const done = await task(await this.entries(), date);
      const text = memoryIndexOf(await this.entries(), date).text;
      if ((await this.files.read(MEMORY_INDEX_FILE).catch(() => null)) !== text) {
        await this.files.write(MEMORY_INDEX_FILE, text);
      }
      const said = what(done);
      if (said !== null) {
        await this.changed(said);
      }
      return done;
    });
  }

  private async ids(sub?: string): Promise<readonly string[]> {
    const names = await this.files.names(sub);
    return names.filter((name) => name.endsWith('.md') && !MEMORY_RESERVED_FILES.has(name)).map((name) => name.slice(0, -3)).filter(isMemoryId);
  }

  private async entries(sub?: string): Promise<readonly MemoryEntry[]> {
    const date = today(this.now());
    const read = await Promise.all(
      (await this.ids(sub)).map(async (id) => {
        // One file that is no text hides itself, not the others.
        const raw = await this.files.read(sub === undefined ? `${id}.md` : `${sub}/${id}.md`).catch(() => null);
        return raw === null ? [] : [parseMemoryEntry(id, raw, date)];
      }),
    );
    return memoryOrder(read.flat(), date);
  }

  private found(entries: readonly MemoryEntry[], id: string): MemoryEntry {
    const entry = entries.find((one) => one.id === id);
    if (entry === undefined) {
      throw gone(id);
    }
    return entry;
  }

  private async put(entry: MemoryEntry): Promise<void> {
    const problem = unsavable(entry);
    if (problem !== null) {
      throw new MemoryRefused('unreadable', problem);
    }
    await this.files.write(`${entry.id}.md`, serializeMemoryEntry(entry));
  }

  /** A copy under a name that is free there. */
  private async archive(entry: MemoryEntry, why: MemoryLeft, date: string, by?: string): Promise<MemoryEntry> {
    const taken = new Set(await this.ids(MEMORY_ARCHIVE_DIR));
    let free = entry.id;
    for (let n = 2; taken.has(free); n += 1) {
      free = `${entry.id}-${n}`;
    }
    const left = { ...archivedMemory(entry, WHY[why], date, by), id: free };
    await this.files.write(archived(free), serializeMemoryEntry(left));
    return left;
  }

  private async problemOf(id: string, sub?: string): Promise<string | null> {
    const raw = await this.files.read(sub === undefined ? `${id}.md` : `${sub}/${id}.md`);
    return raw === null ? null : entryProblem(raw);
  }

  /** What was not read would be written back as its defaults, so such a file is never replaced. */
  private async refuseBroken(id: string, sub?: string): Promise<void> {
    const problem = await this.problemOf(id, sub);
    if (problem !== null) {
      throw new MemoryRefused('unreadable', `${id}.md cannot be read: ${problem}`);
    }
  }
}

function fitting(text: string): string {
  const body = memoryText(text);
  if (body === '') {
    throw new MemoryRefused('empty', 'an entry needs a text');
  }
  if (body.length > MEMORY_BODY_MAX) {
    throw new MemoryRefused('long', `an entry has at most ${MEMORY_BODY_MAX} characters`);
  }
  return body;
}
